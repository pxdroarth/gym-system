import React, { useState } from "react";
import Button from "../ui/Button";
import Modal from "../ui/Modal";

// FIN-10: antes de receber uma mensalidade em atraso, a recepcao ve a multa e
// os juros calculados pelo servidor e pode dispensar os dois, com motivo.

const moeda = (valor) => Number(valor || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function ConfirmarEncargosModal({ simulacao, enviando = false, onConfirmar, onClose }) {
  const [dispensar, setDispensar] = useState(false);
  const [motivo, setMotivo] = useState("");
  const motivoValido = motivo.trim().length >= 3;
  const total = dispensar ? simulacao.valor : simulacao.total;

  function confirmar() {
    if (dispensar && !motivoValido) return;
    onConfirmar({
      encargos_previstos: dispensar ? 0 : simulacao.encargos,
      ...(dispensar ? { dispensar_encargos: true, motivo_dispensa: motivo.trim() } : {}),
    });
  }

  return (
    <Modal
      title="Pagamento em atraso"
      onClose={enviando ? undefined : onClose}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose} disabled={enviando}>Cancelar</Button>
          <Button variant="success" onClick={confirmar} disabled={enviando || (dispensar && !motivoValido)} data-testid="confirmar-encargos">
            {enviando ? "Recebendo..." : `Receber ${moeda(total)}`}
          </Button>
        </>
      )}
    >
      <p className="text-sm text-gray-600">
        Venceu em {new Date(`${String(simulacao.vencimento).slice(0, 10)}T12:00:00`).toLocaleDateString("pt-BR")}: {simulacao.dias_atraso} {simulacao.dias_atraso === 1 ? "dia" : "dias"} de atraso.
      </p>
      <div className="sales-modal-summary" data-testid="resumo-encargos">
        <div className="sales-modal-summary__item">
          <div className="sales-modal-summary__label">Mensalidade</div>
          <div className="sales-modal-summary__value">{moeda(simulacao.valor)}</div>
        </div>
        {simulacao.config?.multa_ativa && (
          <div className="sales-modal-summary__item">
            <div className="sales-modal-summary__label">Multa ({String(simulacao.config.multa_percentual).replace(".", ",")}%)</div>
            <div className="sales-modal-summary__value" style={dispensar ? { textDecoration: "line-through" } : undefined}>{moeda(simulacao.multa)}</div>
          </div>
        )}
        {simulacao.config?.juros_ativo && (
          <div className="sales-modal-summary__item">
            <div className="sales-modal-summary__label">Juros ({String(simulacao.config.juros_mensal_percentual).replace(".", ",")}% ao mês)</div>
            <div className="sales-modal-summary__value" style={dispensar ? { textDecoration: "line-through" } : undefined}>{moeda(simulacao.juros)}</div>
          </div>
        )}
        <div className="sales-modal-summary__item">
          <div className="sales-modal-summary__label">Total a receber</div>
          <div className="sales-modal-summary__value" data-testid="total-com-encargos">{moeda(total)}</div>
        </div>
      </div>
      <label className="mt-3 flex items-center gap-2 text-sm">
        <input type="checkbox" checked={dispensar} onChange={(e) => setDispensar(e.target.checked)} disabled={enviando} data-testid="dispensar-encargos" />
        Dispensar multa e juros deste pagamento
      </label>
      {dispensar && (
        <label className="mt-2 block text-sm">
          Motivo da dispensa
          <input
            className="ui-input mt-1 w-full"
            value={motivo}
            maxLength={500}
            onChange={(e) => setMotivo(e.target.value)}
            disabled={enviando}
            placeholder="Ex.: atraso combinado com o gestor"
            data-testid="motivo-dispensa"
          />
        </label>
      )}
    </Modal>
  );
}

// Valor total recebido num pagamento: mensalidade mais multa e juros.
export function encargosDoPagamento(pagamento) {
  return (Number(pagamento?.multa_centavos || 0) + Number(pagamento?.juros_centavos || 0)) / 100;
}
