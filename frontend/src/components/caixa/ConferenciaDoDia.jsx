import { useEffect, useState } from "react";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { api } from "../../services/Api";
import getApiErrorMessage from "../../utils/getApiErrorMessage";
import { dataBR } from "../../utils/formato";
import Button from "../ui/Button";
import { formatarMoeda } from "./CaixaComum";

const vezes = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const TEXTO = {
  caixa_aberto: (i) => vezes(i.quantidade, "caixa sem encerrar", "caixas sem encerrar"),
  diferenca_nao_conferida: (i) => vezes(i.quantidade, "diferença sem conferência", "diferenças sem conferência"),
  sem_meio: (i) => vezes(i.quantidade, "movimento sem meio de pagamento", "movimentos sem meio de pagamento"),
  fora_do_caixa: (i) => `${vezes(i.quantidade, "recebimento fora do caixa", "recebimentos fora do caixa")} (${formatarMoeda(i.valor)})`,
};

// O que ficou por resolver ontem; a mesma conta roda sozinha de madrugada.
export default function ConferenciaDoDia({ onAbrir }) {
  const [r, setR] = useState(null);
  const [erro, setErro] = useState("");
  useEffect(() => {
    let vivo = true;
    api.get("/caixa/conferencia-do-dia").then(({ data }) => { if (vivo) setR(data); }).catch((e) => { if (vivo && e?.response?.status !== 403) setErro(getApiErrorMessage(e)); });
    return () => { vivo = false; };
  }, []);
  if (erro) return <p role="alert">{erro}</p>;
  if (!r) return null;
  return (
    <div className={`conferencia-dia ${r.ok ? "is-ok" : "is-pendente"}`} data-testid="conferencia-do-dia">
      {r.ok ? <CircleCheck size={20} aria-hidden="true" /> : <TriangleAlert size={20} aria-hidden="true" />}
      <div>
        <strong>Conferência de {dataBR(r.dia)}</strong>
        <p>{r.ok ? "Nada pendente. " : ""}Entrou {formatarMoeda(r.total.entrada)} e saiu {formatarMoeda(r.total.saida)}.</p>
        {!r.ok && <ul>{r.itens.map((i) => (
          <li key={i.tipo}>{TEXTO[i.tipo]?.(i) || i.tipo}{" "}
            {(i.caixas || []).map((c) => <Button key={c.id} size="sm" variant="ghost" onClick={() => onAbrir(c.id)}>{c.operador || `Caixa ${c.id}`}</Button>)}
          </li>
        ))}</ul>}
      </div>
    </div>
  );
}
