import { useState } from "react";
import { toast } from "react-toastify";
import Button from "../ui/Button";
import { salvarPolitica } from "../../services/Api";
import getApiErrorMessage from "../../utils/getApiErrorMessage";

const ROTULO_PERFIL = { recepcao: "Recepção", financeiro: "Financeiro", gestor: "Gestor", admin: "Admin" };

export function Interruptor({ id, ligado, disabled, onChange, rotulo }) {
  return (
    <label className="flex items-center gap-2 text-sm" htmlFor={id} style={{ minWidth: 130 }}>
      <input id={id} type="checkbox" checked={Boolean(ligado)} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      {rotulo}
    </label>
  );
}

function valorParaForm(politica) {
  if (politica.tipo === "percentuais_por_perfil") {
    return Object.fromEntries(politica.perfis.map((p) => [p, politica.valor?.[p] ?? ""]));
  }
  return politica.valor;
}

function valorDoForm(politica, valor) {
  if (politica.tipo === "inteiro" || politica.tipo === "dinheiro") return Number(String(valor).replace(",", "."));
  if (politica.tipo === "percentuais_por_perfil") {
    return Object.fromEntries(politica.perfis.map((p) => [p, valor[p] === "" || valor[p] === null ? null : Number(String(valor[p]).replace(",", "."))]));
  }
  return valor;
}

// Uma politica do catalogo: campo pelo tipo, salvar por politica.
export default function CampoPolitica({ politica, podeAlterar, onSalva }) {
  const [valor, setValor] = useState(valorParaForm(politica));
  const [salvando, setSalvando] = useState(false);
  const bloqueado = !podeAlterar || salvando;
  const id = `politica-${politica.chave.replace(/\W/g, "-")}`;

  async function salvar(novo = valor) {
    setSalvando(true);
    try {
      const r = await salvarPolitica(politica.chave, valorDoForm(politica, novo));
      onSalva({ ...politica, valor: r.valor, personalizada: true, alterada_em: r.alterada_em, alterada_por: r.alterada_por });
      setValor(valorParaForm({ ...politica, valor: r.valor }));
      toast.success(`${politica.rotulo}: salvo.`);
    } catch (error) {
      setValor(valorParaForm(politica));
      toast.error(getApiErrorMessage(error));
    } finally {
      setSalvando(false);
    }
  }

  let campo = null;
  if (politica.tipo === "booleano") {
    campo = (
      <Interruptor id={id} ligado={valor} disabled={bloqueado} rotulo={valor ? "Ligado" : "Desligado"}
        onChange={(v) => { setValor(v); salvar(v); }} />
    );
  } else if (politica.tipo === "opcao") {
    campo = (
      <select id={id} className="ui-input" style={{ maxWidth: 340 }} value={valor} disabled={bloqueado}
        onChange={(e) => { setValor(e.target.value); salvar(e.target.value); }}>
        {politica.opcoes.map((o) => <option key={o.valor} value={o.valor}>{o.rotulo}</option>)}
      </select>
    );
  } else if (politica.tipo === "lista") {
    campo = (
      <div className="flex flex-wrap gap-x-5 gap-y-2" role="group" aria-label={politica.rotulo}>
        {politica.opcoes.map((o) => (
          <Interruptor key={o.valor} id={`${id}-${o.valor}`} ligado={valor.includes(o.valor)} disabled={bloqueado} rotulo={o.rotulo}
            onChange={(v) => { const nova = v ? [...valor, o.valor] : valor.filter((x) => x !== o.valor); setValor(nova); salvar(nova); }} />
        ))}
      </div>
    );
  } else if (politica.tipo === "percentuais_por_perfil") {
    campo = (
      <form className="grid gap-2" onSubmit={(e) => { e.preventDefault(); salvar(); }}>
        <div className="flex flex-wrap gap-3">
          {politica.perfis.map((perfil) => (
            <label key={perfil} className="flex items-center gap-2 text-sm">
              {ROTULO_PERFIL[perfil] || perfil}
              <input className="ui-input" style={{ width: 112 }} type="number" min={politica.min} max={politica.max} step="0.01"
                placeholder="sem limite" value={valor[perfil]} disabled={bloqueado}
                onChange={(e) => setValor({ ...valor, [perfil]: e.target.value })} aria-label={`Desconto máximo ${ROTULO_PERFIL[perfil] || perfil}`} />
              %
            </label>
          ))}
        </div>
        {podeAlterar && <div><Button type="submit" variant="ghost" disabled={salvando}>Salvar</Button></div>}
      </form>
    );
  } else {
    campo = (
      <form className="flex flex-wrap items-center gap-2 text-sm" onSubmit={(e) => { e.preventDefault(); salvar(); }}>
        {politica.tipo === "dinheiro" && <span>R$</span>}
        <input id={id} className="ui-input" style={{ width: 100 }} type="number" min={politica.min} max={politica.max}
          step={politica.tipo === "dinheiro" ? "0.01" : "1"} value={valor} disabled={bloqueado}
          onChange={(e) => setValor(e.target.value)} aria-label={politica.rotulo} />
        {politica.unidade && <span>{politica.unidade}</span>}
        <span className="text-gray-500">(de {politica.min} a {politica.max})</span>
        {podeAlterar && <Button type="submit" variant="ghost" disabled={salvando}>Salvar</Button>}
      </form>
    );
  }

  return (
    <div className="border-t pt-3 mt-3 first:border-t-0 first:pt-0 first:mt-0" data-testid={id}>
      <label htmlFor={id} className="block text-sm font-semibold">{politica.rotulo}</label>
      <p className="mb-2 text-sm text-gray-600">{politica.descricao}</p>
      {campo}
      {politica.personalizada && politica.alterada_em && (
        <p className="mt-1 text-xs text-gray-500">Alterada em {new Date(`${politica.alterada_em.replace(" ", "T")}Z`).toLocaleString("pt-BR")}{politica.alterada_por ? ` por ${politica.alterada_por}` : ""}.</p>
      )}
    </div>
  );
}
