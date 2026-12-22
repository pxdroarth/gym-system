import React from "react";
import Input from "../ui/Input";

// Partes comuns do caixa do turno (L04, sublote E).
export const MEIOS_CAIXA = [
  { value: "dinheiro", label: "Dinheiro", ajuda: "contado na gaveta" },
  { value: "pix", label: "Pix", ajuda: "total do extrato" },
  { value: "cartao_credito", label: "Cartão de crédito", ajuda: "total da maquininha" },
  { value: "cartao_debito", label: "Cartão de débito", ajuda: "total da maquininha" },
  { value: "transferencia", label: "Transferência", ajuda: "total do extrato" },
];

export const contagemVazia = () => Object.fromEntries(MEIOS_CAIXA.map((m) => [m.value, ""]));

export function formatarMoeda(valor) {
  return Number(valor || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export function formatarHorario(iso) {
  if (!iso) return "-";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
}

export function paraNumero(texto) {
  const bruto = String(texto ?? "").trim();
  // "1.234,56" (pt-BR) ou "1234.56": com virgula, o ponto e separador de milhar.
  const limpo = bruto.includes(",") ? bruto.replace(/\./g, "").replace(",", ".") : bruto;
  if (limpo === "") return null;
  const n = Number(limpo);
  return Number.isFinite(n) ? n : NaN;
}

// Campos de contagem por meio; devolve o objeto pronto para a API ou uma mensagem de erro.
export function contagemParaApi(contagem) {
  const saida = {};
  for (const m of MEIOS_CAIXA) {
    const n = paraNumero(contagem[m.value]);
    if (n === null) return { erro: `Informe o valor de ${m.label} (zero se não houve).` };
    if (Number.isNaN(n) || n < 0) return { erro: `Valor inválido em ${m.label}.` };
    saida[m.value] = n;
  }
  return { contagem: saida };
}

export function CamposContagem({ contagem, onChange, idPrefixo = "contagem", className = "grid gap-3 sm:grid-cols-2" }) {
  return (
    <div className={className}>
      {MEIOS_CAIXA.map((m) => (
        <Input key={m.value} id={`${idPrefixo}-${m.value}`} label={`${m.label} (${m.ajuda})`} inputMode="decimal" placeholder="0,00"
          value={contagem[m.value]} onChange={(e) => onChange({ ...contagem, [m.value]: e.target.value })} />
      ))}
    </div>
  );
}

export function ResultadoCaixa({ resultado }) {
  if (!resultado) return null;
  return (
    <div className="space-y-2">
      <div className="ui-table-wrap">
        <table className="ui-table" aria-label="Resultado do caixa por meio">
          <thead><tr><th>Meio</th><th>Esperado</th><th>Informado</th><th>Diferença</th></tr></thead>
          <tbody>
            {resultado.meios.map((m) => (
              <tr key={m.meio} data-meio={m.meio}>
                <td className="font-semibold">{m.rotulo}</td>
                <td>{formatarMoeda(m.esperado)}</td>
                <td>{formatarMoeda(m.contado)}</td>
                <td className={m.diferenca === 0 ? "" : "font-semibold text-red-700"}>{m.diferenca > 0 ? "+" : ""}{formatarMoeda(m.diferenca)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-500">
        Dinheiro esperado = troco inicial {formatarMoeda(resultado.troco_inicial)} + recebimentos + reforços {formatarMoeda(resultado.reforcos)}
        {" "}− sangrias {formatarMoeda(resultado.sangrias)} − devoluções.
      </p>
    </div>
  );
}

export function ListaMovimentos({ movimentos }) {
  if (!movimentos?.length) return <p className="text-sm text-gray-500">Nenhuma sangria ou reforço.</p>;
  return (
    <ul className="space-y-1 text-sm" aria-label="Movimentos do caixa">
      {movimentos.map((m) => (
        <li key={m.id}>
          {formatarHorario(m.registrado_em)} · {m.tipo === "sangria" ? "Sangria" : "Reforço"} {formatarMoeda(m.valor)} · {m.motivo}
        </li>
      ))}
    </ul>
  );
}
