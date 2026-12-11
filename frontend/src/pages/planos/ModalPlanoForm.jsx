import React, { useEffect, useState } from "react";
import { toast } from "react-toastify";
import Button from "../../components/ui/Button";
import Input from "../../components/ui/Input";
import Modal from "../../components/ui/Modal";
import { createPlano, updatePlano } from "../../services/planoService";
import getApiErrorMessage from "../../utils/getApiErrorMessage";

// 2o lote de politicas (10/12/2026): horario de acesso por dia da semana e
// fidelidade com multa de cancelamento, por plano. Na tela, uma faixa por dia.
const DIAS_SEMANA = [
  { id: "1", rotulo: "Seg" }, { id: "2", rotulo: "Ter" }, { id: "3", rotulo: "Qua" }, { id: "4", rotulo: "Qui" },
  { id: "5", rotulo: "Sex" }, { id: "6", rotulo: "Sáb" }, { id: "0", rotulo: "Dom" },
];

function horarioVazio() {
  return Object.fromEntries(DIAS_SEMANA.map((d) => [d.id, { aberto: false, inicio: "06:00", fim: "22:00" }]));
}

function horarioDoPlano(texto) {
  let salvo = null;
  try { salvo = texto ? JSON.parse(texto) : null; } catch (_) { salvo = null; }
  const dias = horarioVazio();
  if (salvo) {
    for (const [dia, faixas] of Object.entries(salvo)) {
      if (dias[dia] && faixas?.[0]) dias[dia] = { aberto: true, inicio: faixas[0][0], fim: faixas[0][1] };
    }
  }
  return { restrito: Boolean(salvo), dias };
}

function horarioParaApi(horario) {
  if (!horario.restrito) return null;
  return Object.fromEntries(Object.entries(horario.dias).filter(([, d]) => d.aberto).map(([dia, d]) => [dia, [[d.inicio, d.fim]]]));
}

function criarFormVazio() {
  return {
    nome: "",
    valor_base: "",
    descricao: "",
    duracao_em_dias: 30,
    quantidade_max_pessoas: 1,
    fidelidade_meses: 0,
    multa_fidelidade_percentual: 0,
    horario: { restrito: false, dias: horarioVazio() },
  };
}

export default function ModalPlanoForm({ open, onClose, planoEdicao, onSalvar }) {
  const [form, setForm] = useState(criarFormVazio());
  const [carregando, setCarregando] = useState(false);

  useEffect(() => {
    if (planoEdicao) {
      setForm({
        nome: planoEdicao.nome || "",
        valor_base: planoEdicao.valor_base || "",
        descricao: planoEdicao.descricao || "",
        duracao_em_dias: planoEdicao.duracao_em_dias || 30,
        quantidade_max_pessoas: planoEdicao.quantidade_max_pessoas || 1,
        fidelidade_meses: planoEdicao.fidelidade_meses || 0,
        multa_fidelidade_percentual: planoEdicao.multa_fidelidade_percentual || 0,
        horario: horarioDoPlano(planoEdicao.horario_acesso_json),
      });
    } else {
      setForm(criarFormVazio());
    }
  }, [planoEdicao, open]);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setForm((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.nome || !form.valor_base || !form.duracao_em_dias || !form.quantidade_max_pessoas) {
      return toast.error("Preencha todos os campos obrigatórios.");
    }

    const quantidadeMaxPessoas = Number(form.quantidade_max_pessoas);
    const { horario, ...resto } = form;
    const payload = {
      ...resto,
      fidelidade_meses: Number(form.fidelidade_meses || 0),
      multa_fidelidade_percentual: Number(form.multa_fidelidade_percentual || 0),
      horario_acesso: horarioParaApi(horario),
      valor_base: Number(form.valor_base),
      duracao_em_dias: Number(form.duracao_em_dias),
      quantidade_max_pessoas: quantidadeMaxPessoas,
      compartilhado: quantidadeMaxPessoas > 1,
    };

    setCarregando(true);
    try {
      if (planoEdicao) {
        await updatePlano(planoEdicao.id, payload);
      } else {
        await createPlano(payload);
      }

      toast.success("Plano salvo com sucesso!");
      onSalvar?.();
    } catch (error) {
      toast.error(getApiErrorMessage(error));
    } finally {
      setCarregando(false);
    }
  };

  if (!open) return null;

  return (
    <Modal title={planoEdicao ? "Editar Plano" : "Novo Plano"} onClose={onClose}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          label="Nome"
          name="nome"
          value={form.nome}
          onChange={handleChange}
          required
        />

        <Input
          label="Valor Base (R$)"
          name="valor_base"
          type="number"
          step="0.01"
          value={form.valor_base}
          onChange={handleChange}
          required
        />

        <Input
          label="Duração (dias)"
          name="duracao_em_dias"
          type="number"
          min="1"
          value={form.duracao_em_dias}
          onChange={handleChange}
          required
        />

        <Input
          label="Quantidade máxima de pessoas"
          name="quantidade_max_pessoas"
          type="number"
          min="1"
          value={form.quantidade_max_pessoas}
          onChange={handleChange}
          required
        />

        <label className="ui-field">
          <span className="ui-field__label">Descrição</span>
          <textarea
            name="descricao"
            value={form.descricao}
            onChange={handleChange}
            className="ui-input min-h-24"
            placeholder="Descrição opcional"
          />
        </label>

        <fieldset className="ui-field" data-testid="plano-fidelidade">
          <span className="ui-field__label">Fidelidade</span>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-2">
              <input className="ui-input" style={{ width: 80 }} type="number" min="0" max="60" name="fidelidade_meses"
                value={form.fidelidade_meses} onChange={handleChange} aria-label="Meses de fidelidade" />
              meses (0 = sem fidelidade)
            </label>
            <label className="flex items-center gap-2">
              Multa
              <input className="ui-input" style={{ width: 80 }} type="number" min="0" max="100" step="0.01" name="multa_fidelidade_percentual"
                value={form.multa_fidelidade_percentual} onChange={handleChange} disabled={!Number(form.fidelidade_meses)}
                aria-label="Percentual da multa de fidelidade" />
              % das mensalidades que faltam
            </label>
          </div>
        </fieldset>

        <fieldset className="ui-field" data-testid="plano-horario">
          <span className="ui-field__label">Horário de acesso</span>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={form.horario.restrito}
              onChange={(e) => setForm((prev) => ({ ...prev, horario: { ...prev.horario, restrito: e.target.checked } }))} />
            Limitar a entrada a dias e horários
          </label>
          {form.horario.restrito && (
            <div className="mt-2 grid gap-1 text-sm">
              {DIAS_SEMANA.map((d) => {
                const dia = form.horario.dias[d.id];
                const mudar = (campo, valor) => setForm((prev) => ({
                  ...prev, horario: { ...prev.horario, dias: { ...prev.horario.dias, [d.id]: { ...prev.horario.dias[d.id], [campo]: valor } } },
                }));
                return (
                  <div key={d.id} className="flex items-center gap-2">
                    <label className="flex items-center gap-2" style={{ minWidth: 64 }}>
                      <input type="checkbox" checked={dia.aberto} onChange={(e) => mudar("aberto", e.target.checked)} aria-label={`Abre ${d.rotulo}`} />
                      {d.rotulo}
                    </label>
                    <input className="ui-input" style={{ width: 110 }} type="time" value={dia.inicio} disabled={!dia.aberto}
                      onChange={(e) => mudar("inicio", e.target.value)} aria-label={`Início ${d.rotulo}`} />
                    às
                    <input className="ui-input" style={{ width: 110 }} type="time" value={dia.fim} disabled={!dia.aberto}
                      onChange={(e) => mudar("fim", e.target.value)} aria-label={`Fim ${d.rotulo}`} />
                  </div>
                );
              })}
            </div>
          )}
        </fieldset>

        <div className="ui-info-item">
          <div className="ui-info-item__label">Tipo do plano</div>
          <div className="ui-info-item__value">
            {Number(form.quantidade_max_pessoas || 1) > 1 ? "Compartilhado" : "Individual"}
          </div>
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" disabled={carregando}>
            {carregando ? "Salvando..." : "Salvar"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
