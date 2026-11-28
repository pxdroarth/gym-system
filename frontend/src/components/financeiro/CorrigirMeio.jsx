import React, { useState } from "react";
import { toast } from "react-toastify";
import Button from "../ui/Button";
import Input from "../ui/Input";
import Modal from "../ui/Modal";
import Select from "../ui/Select";
import useAuth from "../../hooks/useAuth";
import { UI_PERMISSIONS, userHasUiPermission } from "../../utils/permissions";
import { getApiErrorMessage } from "../../utils/getApiErrorMessage";
import { ValoresPorMeio, linhaVazia, paraApi, situacaoPagamento } from "../vendas/PagamentoPorMeio";
import { corrigirMeio } from "../../services/Api";

// Correcao do meio registrado (L04, sublote F). Financeiro, admin ou dono
// trocam o meio por outro valido, com motivo; o valor nao muda. Registro sem
// meio pode ganhar um, com evidencia. Se o registro esta num caixa encerrado, o
// servidor recalcula a diferenca do caixa.

export function usePodeCorrigirMeio() {
  const { user } = useAuth();
  return userHasUiPermission(user, UI_PERMISSIONS.MEIO_CORRIGIR);
}

const paraTexto = (valor) => Number(valor || 0).toFixed(2).replace(".", ",");

export function CorrigirMeioModal({ tipo, registroId, titulo, meios, atual = null, itensAtuais = null, totalCentavos = 0, onClose, onCorrigido }) {
  const multiplo = Array.isArray(itensAtuais);
  const [meio, setMeio] = useState(atual || "");
  const [linhas, setLinhas] = useState(() => (multiplo && itensAtuais.length
    ? itensAtuais.map((i) => ({ meio: i.meio, valor: paraTexto(i.valor) }))
    : [linhaVazia(meios[0]?.value || "dinheiro")]));
  const [motivo, setMotivo] = useState("");
  const [evidencia, setEvidencia] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const semMeioAntes = multiplo ? itensAtuais.length === 0 : !atual;

  async function enviar(event) {
    event.preventDefault();
    if (enviando) return;
    const dados = { tipo, registro_id: registroId, motivo: motivo.trim() };
    if (multiplo) {
      if (!situacaoPagamento(totalCentavos, linhas).quitado) return setErro("Os valores precisam somar o total do registro.");
      dados.itens = paraApi(linhas);
    } else {
      if (!meio) return setErro("Escolha o meio correto.");
      dados.meio = meio;
    }
    if (dados.motivo.length < 3) return setErro("Informe o motivo da correção.");
    if (semMeioAntes && evidencia.trim().length < 3) return setErro("Informe a evidência do meio (comprovante, extrato ou anotação).");
    if (evidencia.trim()) dados.evidencia = evidencia.trim();
    setEnviando(true);
    setErro("");
    try {
      const r = await corrigirMeio(dados);
      const recalculo = r.caixas_recalculados?.[0];
      toast.success(recalculo
        ? `Meio corrigido. O caixa foi recalculado${recalculo.tem_diferenca ? "" : " e ficou sem diferença"}.`
        : "Meio corrigido.");
      onCorrigido?.(r);
      onClose();
    } catch (error) {
      setErro(getApiErrorMessage(error));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal title={titulo} onClose={onClose} className="max-w-lg">
      <form noValidate className="space-y-4" onSubmit={enviar} aria-label="Corrigir meio">
        {multiplo ? (
          <ValoresPorMeio legenda="Meios corretos" idPrefixo="corrigir-meio" rotuloSaldo="Faltam" totalCentavos={totalCentavos}
            linhas={linhas} onChange={setLinhas} meios={meios} />
        ) : (
          <Select label="Meio correto" value={meio} onChange={(e) => setMeio(e.target.value)}>
            <option value="">Selecione</option>
            {meios.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
          </Select>
        )}
        <Input label="Motivo da correção" value={motivo} maxLength={500} onChange={(e) => setMotivo(e.target.value)} />
        <Input label={semMeioAntes ? "Evidência do meio" : "Evidência (opcional)"} value={evidencia} maxLength={500}
          onChange={(e) => setEvidencia(e.target.value)} />
        <p className="text-xs text-gray-500">O valor não muda. Se o registro estiver num caixa já encerrado, a diferença do caixa é recalculada.</p>
        {erro && <div role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</div>}
        <div className="flex justify-end"><Button type="submit" disabled={enviando}>{enviando ? "Corrigindo..." : "Corrigir meio"}</Button></div>
      </form>
    </Modal>
  );
}

// Botao pronto para as listas: abre a janela de correcao.
export function BotaoCorrigirMeio({ rotulo = "Corrigir meio", ...props }) {
  const pode = usePodeCorrigirMeio();
  const [aberto, setAberto] = useState(false);
  if (!pode) return null;
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setAberto(true)}>{rotulo}</Button>
      {aberto && <CorrigirMeioModal {...props} onClose={() => setAberto(false)} />}
    </>
  );
}
