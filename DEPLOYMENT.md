# Free CodeMentor deployment

CodeMentor creates a separate temporary workspace for each browser. The workspace cookie isolates uploads, semantic indexes, and chat history. A different browser or private window starts fresh. The free instance clears workspaces when it sleeps, restarts, or redeploys. The app also releases browser workspaces after an hour of inactivity.

Upload a ZIP or import a public GitHub repository up to 8 MB compressed, then index it. Set GROQ_API_KEY in the Render Environment dashboard. Visitors can use chat without entering a key. Chat is limited to 6 requests per minute per browser, 18 per minute across the service, and 240 per day across the service. Limits apply while the instance runs and reset on restart.

The Render Blueprint uses the Free web-service plan with no paid disk. Deploy from a private Git repository containing these files.
