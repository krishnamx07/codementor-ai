<div align="center">

# CodeMentor

**Explore a codebase by asking questions about the files behind it.**

[**Open CodeMentor ↗**](https://codementor-web-ai.vercel.app/) &nbsp; · &nbsp; [Try the example](#try-the-example) &nbsp; · &nbsp; [Run locally](#run-locally) &nbsp; · &nbsp; [Deploy on Vercel](#deploy-on-vercel)

</div>

<a href="https://codementor-web-ai.vercel.app/">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/workspace-dark.png">
    <img src="docs/images/workspace.png" width="100%" alt="CodeMentor explaining how the Show answer button works in cards.js, with three source files on the left and a saved Studio note on the right">
  </picture>
</a>

CodeMentor is a study notebook for software projects. Import a public GitHub repository or open a ZIP, follow a feature from the interface into the source, and save the explanations you want to revisit. The [hosted app](https://codementor-web-ai.vercel.app/) works without an account or a personal API key.

## Try the example

1. [Open CodeMentor](https://codementor-web-ai.vercel.app/) and select **Try the flashcard example**. The app indexes three files in your browser.
2. Choose **How does the Show answer button work?** Follow the explanation from the button in `index.html` to the click handler in `cards.js`.
3. Ask **“Why does Next card always show the question first?”** Look for the line that resets `flipped` before calling `render()`.
4. Select **Save to note** under the answer. Open **Studio** to edit it or export your notes as Markdown.

For your own project, choose **Add sources** and paste a public GitHub repository URL or select a ZIP. Indexing starts automatically. Export any notes you want to keep before replacing a project.

## Inside the notebook

| Panel | What you can do |
| --- | --- |
| **Sources** | Search indexed files by name or path. Select a file to start a question about it. |
| **Chat** | Ask follow-ups, read streamed answers, and expand the referenced sources to check which files informed a response. |
| **Studio** | Generate a project overview, explore an architecture diagram, trace a code path, or find setup instructions. Save, edit, delete, and export notes. |

On desktop, drag a divider to resize a panel or double-click to reset it. Hide both side panels for more reading space. On mobile, switch between panels using the tabs. The live app remembers your theme and desktop layout in the browser.

## How the hosted app works

```mermaid
flowchart LR
    A[Public GitHub repo] --> C
    B[Local ZIP] --> C
    subgraph Browser
        C[Filter source files] --> D[Build search index]
        D --> E[Select relevant excerpts]
        Q[Your question] --> E
    end
    E -->|Question, excerpts and recent chat| F[Vercel function]
    F --> G[Groq]
    G -->|Streamed answer| F
    F --> H[Chat and source references]
```

The [browser workspace](frontend/src/api/browserWorkspace.js) splits text into overlapping passages and indexes words from file paths and contents. For broad questions, [project context selection](frontend/src/api/projectContext.js) prioritizes files such as READMEs and manifests. The [answer function](frontend/api/answer.js) checks request limits and calls Groq with a server-side key.

### Data and limits

- **Source handling.** The browser reads ZIP files and builds the index locally. GitHub imports can use a Vercel archive proxy or fetch files from GitHub. Chat sends selected excerpts, paths, the question, and recent conversation to the answer service and Groq. Remove secrets and sensitive material before importing.
- **Notebook storage.** Source backups use IndexedDB. Chat, notes, and the current notebook state use browser session storage. Refreshing the same tab can restore the notebook. You can lose work if you close the tab or clear site data. Export important notes before leaving.
- **Import limits.** The [source filter](frontend/src/api/projectSources.js) accepts up to 10,000 eligible files totaling 64 MiB of readable source. It skips individual files over 1 MiB, unsupported formats, `.env*` files, and common dependency and build directories. ZIP archives can contain up to 100,000 entries.
- **Answer quality.** The model sees selected passages. Check generated commands and architecture diagrams against the referenced files. If chat is busy, follow the retry timer.

## Run locally

Use Git and Node.js 22 with npm.

```bash
git clone https://github.com/krishnamx07/codementor-ai.git
cd codementor-ai/frontend
npm ci
npm run dev -- --mode browser
```

Open [localhost:5173](http://localhost:5173) to try the interface, upload a ZIP, and test browser indexing. The Vite dev server alone does not run the Vercel answer function or the GitHub archive rewrite. Use the hosted app for chat or deploy your own instance below.

Run these checks from `frontend/` to test and build the browser client.

```bash
node --test tests/*.test.js
npm run build -- --mode browser
```

## Deploy on Vercel

1. Import your fork into Vercel. Set the **Root Directory** to `frontend` and select **Vite**.
2. Add `GROQ_API_KEY` to the server-side environment. Keep it out of the repository and client-side `VITE_*` variables.
3. Use the [included Vercel configuration](frontend/vercel.json). It builds with `npm run build -- --mode browser`, routes GitHub archives, and configures the answer function.
4. Set the allowed origin in [`frontend/api/answer.js`](frontend/api/answer.js) to your exact production origin, including `https://` and no trailing slash. Redeploy after changing it. A mismatched origin causes chat to return HTTP 403.
5. Open the deployment in a fresh browser session. Load the flashcard example, send a question, check its source references, and refresh to confirm the chat returns.

<details>
<summary><strong>Alternative deployment with Python and Docker</strong></summary>

The [Dockerfile](Dockerfile) builds the React client and serves it through [FastAPI](backend/hosted.py). This version uses [FastEmbed and SQLite](backend/services/rag_free.py) for server-side retrieval. The public Vercel deployment uses the browser index described above.

With Docker running and `GROQ_API_KEY` already set in your shell, run these commands from the repository root.

```bash
docker build -t codementor .
docker run --rm -p 127.0.0.1:10000:10000 -e GROQ_API_KEY codementor
```

Open [localhost:10000](http://localhost:10000). The first build downloads the embedding model.

</details>

---

[Open CodeMentor](https://codementor-web-ai.vercel.app/) · [Report an issue](https://github.com/krishnamx07/codementor-ai/issues)
