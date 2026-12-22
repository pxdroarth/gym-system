import { api } from "./Api";

export const fetchRelatorios = async () => (await api.get("/relatorios")).data;
export const fetchRelatorio = async (chave, params = {}) => (await api.get(`/relatorios/${chave}`, { params })).data;
