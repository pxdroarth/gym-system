import { useEffect, useState } from "react";

// Devolve o valor depois de `ms` sem mudancas: evita uma chamada por tecla.
export default function useValorAtrasado(valor, ms = 300) {
  const [atrasado, setAtrasado] = useState(valor);
  useEffect(() => {
    const t = setTimeout(() => setAtrasado(valor), ms);
    return () => clearTimeout(t);
  }, [valor, ms]);
  return atrasado;
}
