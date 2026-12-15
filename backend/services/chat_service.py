import os
from groq import Groq
from services.file_service import read_project_files_with_content
from services.rag_free import search_relevant_chunks

MODEL_NAME = os.getenv("GROQ_MODEL", "openai/gpt-oss-20b")

chat_history = []
llm = None


def get_llm():
    global llm

    if llm:
        return llm

    api_key = os.getenv("GROQ_API_KEY")
    if not api_key:
        raise ValueError("GROQ_API_KEY not found.")

    llm = Groq(api_key=api_key)
    return llm


ARCHITECTURE_MARKER = "\n\nShow the high-level architecture supported by the retrieved code."


def architecture_sources(question):
    queries = (
        question,
        "main user workflow request lifecycle entry point frontend user action result",
        "service integrations external API model inference database storage persistence",
    )
    snippets = {}
    for query in queries:
        for chunk in search_relevant_chunks(query, k=4):
            key = (chunk.metadata.get("source", "Unknown File"), chunk.page_content)
            snippets[key] = None

    # Read the overview together so section boundaries do not split the user journey.
    overview = next(
        (file for file in read_project_files_with_content()
         if file["path"].lower() in {"readme.md", "readme.txt"}),
        None,
    )
    overview_snippets = []
    if overview:
        sections = overview["content"].split("\n## ")
        relevant = [
            section for section in sections[1:]
            if any(term in section.split("\n", 1)[0].lower()
                   for term in ("architecture", "lifecycle", "how it works", "workflow", "data flow"))
        ]
        overview_snippets.append((overview["path"], "\n\n".join(relevant)[:6500] if relevant else overview["content"][:4500]))
    return overview_snippets + list(snippets)


def ask_question(question):
    request, marker, _ = question.partition(ARCHITECTURE_MARKER)
    snippets = architecture_sources(request) if marker else [
        (chunk.metadata.get("source", "Unknown File"), chunk.page_content)
        for chunk in search_relevant_chunks(question, k=4)
    ]

    if not snippets:
        return {
            "answer": "I couldn't find any related code.",
            "sources": [],
        }

    context = ""
    sources = []

    for file, snippet in snippets:
        context += f"\nFile: {file}\n{snippet}\n"

        if file not in sources:
            sources.append(file)

    history = ""

    for msg in chat_history:
        role = "User" if msg["role"] == "user" else "AI"
        history += f"{role}: {msg['text']}\n"

    prompt = f"""
You are an AI Code Mentor.

Use only the given code to answer.

Previous Conversation:
{history}

Code:
{context}

Question:
{question}

Answer:
"""

    result = get_llm().chat.completions.create(
        model=MODEL_NAME,
        messages=[{"role": "user", "content": prompt}],
        temperature=0.2,
    )
    answer = result.choices[0].message.content or ""

    chat_history.extend([
        {"role": "user", "text": request if marker else question},
        {"role": "ai", "text": answer, "sources": sources},
    ])

    chat_history[:] = chat_history[-10:]

    return {
        "answer": answer,
        "sources": sources,
    }


def clear_conversation_history():
    chat_history.clear()


def get_conversation_history():
    return chat_history
