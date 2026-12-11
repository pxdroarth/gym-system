import React, { useEffect, useState } from "react";
import Modal from "../ui/Modal";
import Button from "../ui/Button";
import { preverSolicitacaoAluno, solicitarAluno } from "../../services/solicitacaoAlunoService";
import { getApiErrorMessage } from "../../utils/getApiErrorMessage";

// Pedido de cancelamento ou trancamento feito pela recepcao (10/12/2026). A
// previa mostra o efeito calculado hoje; o gestor decide na fila e o calculo
// e refeito na aprovacao.
export const dataBR = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "—");
export const moeda = (v) => Number(v || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const hojeLocal = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());

export function ResumoCancelamento({ previa }) {
  if (!previa) return null;
  return (
    <ul className="space-y-1 text-sm" data-testid="previa-cancelamento">
      <li>{previa.acesso_ate ? <>Entra até <strong>{dataBR(previa.acesso_ate)}</strong>, o fim do último ciclo cobrado.</> : "Sem ciclo vigente: o cancelamento vale na aprovação."}</li>
      {previa.proximo_ciclo_cobrado && (
        <li>Aviso prévio de {previa.aviso_previo_dias} dias: cobra o ciclo de {dataBR(previa.proximo_ciclo_cobrado.data_inicio)} a {dataBR(previa.proximo_ciclo_cobrado.data_fim)} ({moeda(previa.proximo_ciclo_cobrado.valor_cobrado)}).</li>
      )}
      {previa.multa ? (
        <li>Multa de fidelidade: {previa.multa.percentual}% de {previa.multa.meses_restantes} mensalidades restantes ({previa.multa.meses_cumpridos} de {previa.multa.fidelidade_meses} meses cumpridos) = <strong>{moeda(previa.multa.valor)}</strong>, paga na recepção.</li>
      ) : <li>Sem multa de fidelidade.</li>}
    </ul>
  );
}

export function ResumoTrancamento({ previa }) {
  if (!previa) return null;
  return (
    <ul className="space-y-1 text-sm" data-testid="previa-trancamento">
      <li>Trancado de <strong>{dataBR(previa.inicio)}</strong> a <strong>{dataBR(previa.fim)}</strong> ({previa.dias} dias), sem entrada no período.</li>
      <li>O ciclo pago passa a terminar em {dataBR(previa.ciclo?.data_fim_nova)}; o vencimento muda do dia {previa.dia_vencimento_anterior} para o dia {previa.dia_vencimento_novo}.</li>
      <li>Restam {previa.dias_restantes_no_ano} dias de trancamento em {previa.ano}.</li>
    </ul>
  );
}

export function SolicitacaoContratoModal({ aluno, tipo, onClose, onEnviada }) {
  const [motivo, setMotivo] = useState("");
  const [inicio, setInicio] = useState(hojeLocal());
  const [dias, setDias] = useState(7);
  const [previa, setPrevia] = useState(null);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const cancelamento = tipo === "cancelamento";

  useEffect(() => {
    let ativo = true;
    setErro("");
    preverSolicitacaoAluno({ aluno_id: aluno.id, tipo, ...(cancelamento ? {} : { inicio, dias }) })
      .then((p) => ativo && setPrevia(p))
      .catch((e) => { if (ativo) { setPrevia(null); setErro(getApiErrorMessage(e)); } });
    return () => { ativo = false; };
  }, [aluno.id, tipo, inicio, dias, cancelamento]);

  async function enviar() {
    setEnviando(true);
    setErro("");
    try {
      await solicitarAluno({ aluno_id: aluno.id, tipo, motivo, ...(cancelamento ? {} : { inicio, dias: Number(dias) }) });
      onEnviada?.();
    } catch (e) {
      setErro(getApiErrorMessage(e));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Modal
      title={cancelamento ? `Cancelar matrícula de ${aluno.nome}` : `Trancar matrícula de ${aluno.nome}`}
      onClose={onClose}
      footer={<>
        <Button variant="ghost" onClick={onClose}>Voltar</Button>
        <Button onClick={enviar} disabled={enviando || !previa || motivo.trim().length < 3}>{enviando ? "Enviando…" : "Pedir ao gestor"}</Button>
      </>}
    >
      <div className="space-y-3">
        {!cancelamento && (
          <div className="flex flex-wrap gap-3">
            <label className="text-sm">Início<br /><input type="date" className="ui-input" value={inicio} min={hojeLocal()} onChange={(e) => setInicio(e.target.value)} aria-label="Início do trancamento" /></label>
            <label className="text-sm">Dias<br /><input type="number" className="ui-input" style={{ width: 96 }} min={1} value={dias} onChange={(e) => setDias(e.target.value)} aria-label="Dias de trancamento" /></label>
          </div>
        )}
        {erro && <div role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{erro}</div>}
        {cancelamento ? <ResumoCancelamento previa={previa} /> : <ResumoTrancamento previa={previa} />}
        <label className="block text-sm">Motivo
          <textarea className="ui-input w-full" rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} aria-label="Motivo do pedido" />
        </label>
        <p className="text-xs text-gray-500">O pedido vai para a fila do gestor. Nada muda até a aprovação, quando o cálculo é refeito com a data do dia.</p>
      </div>
    </Modal>
  );
}
