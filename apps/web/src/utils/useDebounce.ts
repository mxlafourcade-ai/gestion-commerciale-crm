import { useEffect, useState } from "react";

/** Renvoie la valeur après qu'elle est restée stable pendant `delai` ms. */
export function useDebounce<T>(valeur: T, delai = 300): T {
  const [stable, setStable] = useState(valeur);
  useEffect(() => {
    const t = setTimeout(() => setStable(valeur), delai);
    return () => clearTimeout(t);
  }, [valeur, delai]);
  return stable;
}
