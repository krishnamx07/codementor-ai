import axios from "axios";

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? (import.meta.env.PROD ? "" : "http://localhost:8000");

const api = axios.create({
  baseURL: API_BASE_URL,
});

export default api;

export async function openWorkspace(signal) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      // Establish the first-party workspace cookie before fetching conversation history.
      const project = await api.get("/api/files", { signal, timeout: 70000 });
      if (!Array.isArray(project.data?.files)) throw new Error("Unexpected startup response");
      const history = await api.get("/api/chat/history", { signal, timeout: 30000 });
      if (!Array.isArray(history.data?.history)) throw new Error("Unexpected history response");
      return [project, history];
    } catch (error) {
      if (signal.aborted || attempt === 4) throw error;
      const status = error.response?.status;
      if (status && status < 500 && status !== 429) throw error;
      await new Promise(resolve => setTimeout(resolve, 2500 * (attempt + 1)));
      if (signal.aborted) throw error;
    }
  }
}
