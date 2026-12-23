import { useEffect, useState } from "react";
import { CircleCheck, CircleDashed, CircleX } from "lucide-react";
import { toast } from "react-toastify";
import { api } from "../../services/Api";
import getApiErrorMessage from "../../utils/getApiErrorMessage";
import { accessDateTime } from "../AccessHistory";
import { confirm } from "../confirm";
import Badge from "../ui/Badge";
import Button from "../ui/Button";
import Input from "../ui/Input";
import Select from "../ui/Select";

export const NOME_METODO = { facial: "Facial", digital: "Digital", cartao: "Cartão", qrcode: "QR Code" };
const BIOMETRIA = ["facial", "digital"];

// Imagem do QR so na hora do cadastro: o sistema guarda o codigo embaralhado.
function ImagemQr({ codigo }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let vivo = true;
    import("qrcode-generator").then(({ default: qrcode }) => {
      const qr = qrcode(0, "M");
      qr.addData(codigo);
      qr.make();
      if (vivo) setSrc(qr.createDataURL(6, 12));
    });
    return () => { vivo = false; };
  }, [codigo]);
  return src ? <a href={src} download="qr-code-aluno.gif"><img src={src} alt="QR Code de entrada do aluno" width="190" height="190" /></a> : null;
}

function Cadastro({ tipo, aluno, equipamentos, onPronto, onCancelar }) {
  const [numero, setNumero] = useState("");
  const [equipamento, setEquipamento] = useState(equipamentos[0]?.id || "");
  const [consentimento, setConsentimento] = useState(false);
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState(false);
  const biometria = BIOMETRIA.includes(tipo);

  async function salvar(e) {
    e.preventDefault();
    setEnviando(true);
    setErro("");
    try {
      const { data } = await api.post(`/integracoes/alunos/${aluno.id}/credenciais`, { tipo, identificador: numero, equipamento_id: equipamento || undefined, consentimento });
      onPronto(data);
    } catch (falha) { setErro(getApiErrorMessage(falha)); setEnviando(false); }
  }

  if (biometria && !equipamentos.length) return <p className="text-sm">Cadastre e ligue um equipamento em Integrações antes de coletar a biometria. <Button size="sm" variant="ghost" onClick={onCancelar}>Fechar</Button></p>;
  return (
    <form className="space-y-3" onSubmit={salvar} aria-label={`Cadastrar ${NOME_METODO[tipo]}`}>
      {tipo === "cartao" && <Input label="Número do cartão (digite ou passe no leitor USB)" value={numero} onChange={(e) => setNumero(e.target.value)} required minLength={4} maxLength={40} autoFocus autoComplete="off" />}
      {biometria && <>
        <Select label="Equipamento que vai coletar" value={equipamento} onChange={(e) => setEquipamento(e.target.value)}>
          {equipamentos.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
        </Select>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" checked={consentimento} onChange={(e) => setConsentimento(e.target.checked)} />
          <span>O aluno autorizou o uso da biometria para entrar na academia. Ele pode pedir a remoção a qualquer momento e usar cartão ou QR Code.</span>
        </label>
      </>}
      {tipo === "qrcode" && <p className="text-sm">O sistema cria um código só deste aluno. A imagem aparece uma vez, para baixar ou imprimir.</p>}
      {erro && <p role="alert">{erro}</p>}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={enviando || (biometria && !consentimento)}>{enviando ? "Cadastrando…" : tipo === "qrcode" ? "Gerar QR Code" : "Cadastrar"}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancelar}>Voltar</Button>
      </div>
    </form>
  );
}

// Facial, digital, cartao e QR Code de um aluno: ver, cadastrar, testar e remover.
export default function CredenciaisAluno({ aluno, onMudou }) {
  const [dados, setDados] = useState(null);
  const [equipamentos, setEquipamentos] = useState([]);
  const [cadastrando, setCadastrando] = useState("");
  const [novo, setNovo] = useState(null);
  const [teste, setTeste] = useState(null);
  const [erro, setErro] = useState("");

  async function carregar() {
    try {
      const [c, e] = await Promise.all([api.get(`/integracoes/alunos/${aluno.id}/credenciais`), api.get("/integracoes/equipamentos")]);
      setDados(c.data);
      setEquipamentos(e.data.filter((x) => x.status === "ativo" && x.conexao !== "aguardando_programa_local"));
      setErro("");
    } catch (falha) { setErro(getApiErrorMessage(falha)); }
  }
  useEffect(() => { carregar(); }, [aluno.id]);

  async function remover(c) {
    if (!(await confirm({ title: `Remover ${NOME_METODO[c.tipo]}`, message: `${aluno.nome} deixa de entrar por ${NOME_METODO[c.tipo]}.`, confirmText: "Remover", variant: "danger" }))) return;
    try {
      const { data } = await api.delete(`/integracoes/credenciais/${c.id}`);
      toast.success(data.apagar_no_equipamento ? "Removida aqui. Apague também o cadastro da pessoa no equipamento." : `${NOME_METODO[c.tipo]} removido.`);
      setNovo(null); setTeste(null);
      await carregar(); onMudou?.();
    } catch (falha) { toast.error(getApiErrorMessage(falha)); }
  }

  async function testar(c) {
    const simulado = equipamentos.find((e) => e.simulado && e.conexao === "online");
    if (!simulado) return setTeste({ tipo: c.tipo, aviso: "Peça para o aluno passar no equipamento e veja o resultado na aba Monitor." });
    try {
      const { data } = await api.post(`/integracoes/equipamentos/${simulado.id}/teste-de-leitura`, { aluno_id: aluno.id, tipo: c.tipo });
      return setTeste({ tipo: c.tipo, ...data, equipamento: simulado.nome });
    } catch (falha) { return setTeste({ tipo: c.tipo, aviso: getApiErrorMessage(falha) }); }
  }

  if (erro) return <p role="alert">{erro}</p>;
  if (!dados) return <p role="status">Carregando formas de entrada…</p>;
  const tipos = Object.keys(NOME_METODO).filter((t) => dados.metodos.includes(t) || dados.credenciais.some((c) => c.tipo === t));
  if (!tipos.length) return <p>A academia não usa facial, digital, cartão nem QR Code. Isso muda em Integrações, na aba Regras.</p>;
  return (
    <ul className="lista-linhas" aria-label="Formas de entrada do aluno">{tipos.map((tipo) => {
      const c = dados.credenciais.find((x) => x.tipo === tipo);
      return (
        <li key={tipo} data-metodo={tipo} className="lista-linhas__bloco">
          <div className="lista-linhas__topo">
            <div>
              <strong>{NOME_METODO[tipo]}</strong>{" "}
              {!c ? <Badge tone="gray"><CircleDashed size={13} /> Não cadastrado</Badge>
                : c.situacao === "pendente" ? <Badge tone="amber">Falta coletar no equipamento</Badge>
                  : <Badge tone="green"><CircleCheck size={13} /> Cadastrado</Badge>}
              {!dados.metodos.includes(tipo) && <Badge tone="amber">Desligado nas regras</Badge>}
              {c && <><br /><small>{c.final ? `Final ${c.final} · ` : ""}{accessDateTime(c.cadastrada_em)}{c.registrado_por ? ` por ${c.registrado_por}` : ""}{c.consentimento_em ? " · com autorização do aluno" : ""}</small></>}
            </div>
            <div className="flex flex-wrap gap-2">
              {!c && cadastrando !== tipo && <Button size="sm" onClick={() => { setNovo(null); setCadastrando(tipo); }}>Cadastrar</Button>}
              {c && BIOMETRIA.includes(tipo) && <Button size="sm" variant="secondary" onClick={() => testar(c)}>Testar leitura</Button>}
              {c && <Button size="sm" variant="ghost" onClick={() => remover(c)}>Remover</Button>}
            </div>
          </div>
          {cadastrando === tipo && !c && <Cadastro tipo={tipo} aluno={aluno} equipamentos={equipamentos} onCancelar={() => setCadastrando("")}
            onPronto={async (nova) => { setCadastrando(""); setNovo(nova); await carregar(); onMudou?.(); }} />}
          {novo?.tipo === tipo && c && (tipo === "qrcode"
            ? <div role="status"><ImagemQr codigo={novo.codigo} /><p className="text-sm">Código: <code>{novo.codigo}</code></p><p className="text-sm">Baixe ou imprima agora: a imagem não aparece de novo. Se perder, remova e gere outro.</p></div>
            : novo.situacao === "pendente"
              ? <p role="status" className="text-sm">No equipamento, cadastre a pessoa com o código <strong>{novo.codigo}</strong> e colete a {NOME_METODO[tipo].toLowerCase()}. Na primeira leitura, a situação muda para Cadastrado.</p>
              : <p role="status" className="text-sm">{NOME_METODO[tipo]} cadastrado.</p>)}
          {teste?.tipo === tipo && c && (
            <p role="status" className="text-sm">{teste.aviso || <>
              {teste.decisao === "liberado" ? <CircleCheck size={15} className="inline text-green-700" /> : <CircleX size={15} className="inline text-red-700" />}{" "}
              {teste.equipamento} reconheceu {teste.aluno?.nome || "o aluno"}. {teste.decisao === "liberado" ? "A entrada seria liberada." : `A entrada seria negada: ${String(teste.motivo || "").replaceAll("_", " ")}.`} Este teste não conta como entrada.
            </>}</p>
          )}
        </li>
      );
    })}</ul>
  );
}
