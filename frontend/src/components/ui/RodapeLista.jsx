import Pagination from "./Pagination";

// Contagem e paginas de uma lista de usePagina.
export default function RodapeLista({ lista, um, varios }) {
  if (!lista.total) return null;
  return (
    <div className="gym-table-footer">
      <span>{lista.total} {lista.total === 1 ? um : varios}</span>
      {lista.paginas > 1 && <Pagination page={lista.pagina} totalPages={lista.paginas} onPageChange={lista.setPagina} />}
    </div>
  );
}
