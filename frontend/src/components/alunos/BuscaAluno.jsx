import { useEffect, useId, useRef, useState } from "react";
import { fetchAlunosPesquisa } from "../../services/alunoService";
import useValorAtrasado from "../../hooks/useValorAtrasado";
import getApiErrorMessage from "../../utils/getApiErrorMessage";

// Escolha de aluno por busca (nome, matricula ou telefone), sem carregar a
// lista inteira. Teclado: setas, Enter e Esc.
export default function BuscaAluno({ label = "Aluno", valor, onEscolher, required = false, autoFocus = false }) {
  const base = useId();
  const [texto, setTexto] = useState(valor?.nome || "");
  const [aberto, setAberto] = useState(false);
  const [itens, setItens] = useState([]);
  const [ativo, setAtivo] = useState(0);
  const [estado, setEstado] = useState("");
  const termo = useValorAtrasado(texto.trim(), 250);
  const raiz = useRef(null);

  useEffect(() => {
    if (!aberto || valor || termo.length < 2) { setItens([]); setEstado(""); return undefined; }
    let vivo = true;
    setEstado("Buscando…");
    fetchAlunosPesquisa({ termo, pagina: 1, limite: 8 }).then((r) => {
      if (!vivo) return;
      setItens(r.alunos || []);
      setAtivo(0);
      setEstado(r.alunos?.length ? "" : "Nenhum aluno encontrado.");
    }).catch((e) => { if (vivo) { setItens([]); setEstado(getApiErrorMessage(e)); } });
    return () => { vivo = false; };
  }, [termo, aberto, valor]);

  function escolher(aluno) {
    onEscolher(aluno);
    setTexto(`${aluno.nome} · ${aluno.matricula}`);
    setAberto(false);
  }

  function teclar(e) {
    if (e.key === "Escape" && aberto) { e.stopPropagation(); setAberto(false); return; }
    if (!itens.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setAtivo((i) => (i + 1) % itens.length); }
    if (e.key === "ArrowUp") { e.preventDefault(); setAtivo((i) => (i - 1 + itens.length) % itens.length); }
    if (e.key === "Enter") { e.preventDefault(); escolher(itens[ativo]); }
  }

  const listaVisivel = aberto && !valor && texto.trim().length >= 2;
  return (
    <div className="busca-aluno" ref={raiz} onBlur={(e) => { if (!raiz.current?.contains(e.relatedTarget)) setAberto(false); }}>
      <label className="ui-field">
        <span className="ui-field__label">{label}</span>
        <input
          className="ui-input" type="text" role="combobox" autoComplete="off" autoFocus={autoFocus} required={required}
          placeholder="Nome, matrícula ou telefone" value={texto}
          aria-expanded={listaVisivel} aria-controls={`${base}-lista`} aria-autocomplete="list"
          aria-activedescendant={listaVisivel && itens.length ? `${base}-${itens[ativo].id}` : undefined}
          onFocus={() => setAberto(true)} onKeyDown={teclar}
          onChange={(e) => { setTexto(e.target.value); setAberto(true); if (valor) onEscolher(null); }}
        />
      </label>
      {listaVisivel && (
        <ul className="busca-aluno__lista" id={`${base}-lista`} role="listbox" aria-label={`Resultados para ${label}`}>
          {itens.map((a, i) => (
            <li key={a.id} id={`${base}-${a.id}`} role="option" aria-selected={i === ativo} tabIndex={-1}
              className={i === ativo ? "is-ativo" : ""} onMouseEnter={() => setAtivo(i)}
              onMouseDown={(e) => e.preventDefault()} onClick={() => escolher(a)}>
              <strong>{a.nome}</strong><small>Matrícula {a.matricula}{a.plano_nome ? ` · ${a.plano_nome}` : ""}</small>
            </li>
          ))}
          {estado && <li className="busca-aluno__estado" aria-live="polite">{estado}</li>}
        </ul>
      )}
    </div>
  );
}
