// CSV para o Excel em portugues: separador ";", virgula decimal e BOM.
// Texto que comeca com = + - @ ganha um apostrofo para nao virar formula.
export function montarCsv(colunas, linhas) {
  const celula = (valor, tipo) => {
    if (valor === null || valor === undefined) return "";
    if (tipo === "moeda") return Number(valor).toFixed(2).replace(".", ",");
    if (tipo === "data") return String(valor).slice(0, 10).split("-").reverse().join("/");
    const texto = String(valor);
    const seguro = tipo === "texto" && /^[=+\-@\t\r]/.test(texto) ? `'${texto}` : texto;
    return /[";\r\n]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
  };
  return [colunas.map((c) => celula(c.rotulo, "texto")).join(";"),
    ...linhas.map((l) => colunas.map((c) => celula(l[c.chave], c.tipo)).join(";"))].join("\r\n");
}

export function baixarCsv(nome, colunas, linhas) {
  const url = URL.createObjectURL(new Blob(["\uFEFF", montarCsv(colunas, linhas)], { type: "text/csv;charset=utf-8" }));
  Object.assign(document.createElement("a"), { href: url, download: nome }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
