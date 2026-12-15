# Free CodeMentor deployment on Render

This build uses Render's Free web service plan with no paid disk. It serves React and FastAPI on one HTTPS URL. A small ONNX model performs semantic search locally and SQLite stores the index while the instance is active. Use this deployment as a private notebook for one owner.

Connect a private Git repository containing this package in Render and create a Blueprint. Review the plan before applying: it should display Free and list no disk. When prompted, enter a Groq API key in the dashboard's secret field named GROQ_API_KEY. Use a key from a free Groq account and stay within its limits. Render generates CODEMENTOR_PASSWORD. Retrieve it from the Environment page and sign in with the username codementor.

Try a small ZIP or public GitHub repository, index it, and ask a question. Indexing is limited to 3,000 excerpts on this build. The Free instance sleeps after 15 idle minutes. Sleep, restarts and redeploys clear the uploaded project, index, and server chat. Keep a local ZIP if you want to reload it. Export any notes you need to keep.
