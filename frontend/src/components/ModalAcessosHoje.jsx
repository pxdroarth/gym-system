import { useEffect, useState } from "react";
import { ArrowDownUp } from "lucide-react";
import { Link } from "react-router-dom";
import AccessHistory, { operationalDay } from "./AccessHistory";
import Button from "./ui/Button";
import Input from "./ui/Input";
import Modal from "./ui/Modal";
import Pagination from "./ui/Pagination";
import useAuth from "../hooks/useAuth";
import useValorAtrasado from "../hooks/useValorAtrasado";
import { fetchAcessosPagina } from "../services/acessoService";
import getApiErrorMessage from "../utils/getApiErrorMessage";

const POR_PAGINA = 20;

export default function ModalAcessosHoje({ onClose }) {
  const { currentUnit } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [ascending, setAscending] = useState(false);
  const [page, setPage] = useState(1);
  const termo = useValorAtrasado(query.trim());
  const today = operationalDay();

  useEffect(() => {
    let active = true;
    fetchAcessosPagina({ data: today, termo, ordem: ascending ? "asc" : "desc", pagina: page, limite: POR_PAGINA })
      .then((r) => { if (active) { setData(r); setError(""); } })
      .catch((failure) => { if (active) setError(getApiErrorMessage(failure)); });
    return () => { active = false; };
  }, [today, termo, ascending, page]);

  return (
    <Modal title="Acessos do Dia" onClose={onClose} className="max-w-5xl" footer={
      <Link to={`/acessos?data=${today}`} onClick={onClose}>Ver todos os acessos →</Link>
    }>
      <div className="space-y-4">
        <p>{currentUnit?.nome} · {today.split("-").reverse().join("/")} · {data?.total ?? 0} registro(s)</p>
        <div className="gym-filters">
          <Input label="Buscar aluno" type="search" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1); }} />
          <Button variant="secondary" onClick={() => { setAscending(!ascending); setPage(1); }}>
            <ArrowDownUp size={15} /> {ascending ? "Mais antigos primeiro" : "Mais recentes primeiro"}
          </Button>
        </div>
        {error ? <p role="alert">{error}</p> : data ? <>
          <AccessHistory rows={data.data} unit={currentUnit} />
          {data.total > POR_PAGINA && <Pagination page={page} totalPages={Math.ceil(data.total / POR_PAGINA)} onPageChange={setPage} />}
        </> : <p role="status">Carregando acessos…</p>}
      </div>
    </Modal>
  );
}
