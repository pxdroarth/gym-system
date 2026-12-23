import { useCallback, useEffect, useRef, useState } from "react";
import { api, faltaMotivo } from "../services/Api";
import getApiErrorMessage from "../utils/getApiErrorMessage";

// Lista paginada no servidor: guarda a pagina, volta para a primeira quando o
// filtro muda e ignora resposta atrasada. `filtros` vazios nao vao na consulta.
export default function usePagina(url, filtros = {}, { limite = 20, ativo = true, semMotivo = false } = {}) {
  const chave = JSON.stringify(Object.entries(filtros).filter(([, v]) => v !== "" && v !== null && v !== undefined));
  const [estado, setEstado] = useState({ chave, pagina: 1 });
  const [resposta, setResposta] = useState(null);
  const [erro, setErro] = useState("");
  const [precisaMotivo, setPrecisaMotivo] = useState(false);
  const pedido = useRef(0);
  const pagina = estado.chave === chave ? estado.pagina : 1;

  const recarregar = useCallback(async () => {
    const meu = ++pedido.current;
    try {
      const { data } = await api.get(url, { params: { ...Object.fromEntries(JSON.parse(chave)), pagina, limite }, semMotivo });
      if (meu !== pedido.current) return null;
      setErro("");
      setPrecisaMotivo(false);
      // A ultima linha da pagina saiu: volta para a ultima que existe.
      const ultima = Math.max(1, Math.ceil(data.total / limite));
      if (pagina > ultima) setEstado({ chave, pagina: ultima });
      else setResposta(data);
      return data;
    } catch (e) {
      if (meu === pedido.current) { setErro(getApiErrorMessage(e)); setPrecisaMotivo(faltaMotivo(e)); }
      return null;
    }
  }, [url, chave, pagina, limite, semMotivo]);

  // Meio segundo de folga na digitacao; troca de pagina e imediata.
  const primeira = useRef(true);
  useEffect(() => {
    if (!ativo) return undefined;
    const espera = primeira.current || estado.chave === chave ? 0 : 300;
    primeira.current = false;
    const t = setTimeout(recarregar, espera);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recarregar, ativo]);

  return {
    resposta, itens: resposta?.data || [], total: Number(resposta?.total || 0), carregando: !resposta && !erro, erro, precisaMotivo,
    pagina, paginas: Math.max(1, Math.ceil(Number(resposta?.total || 0) / limite)),
    setPagina: (p) => setEstado({ chave, pagina: p }), recarregar,
  };
}
