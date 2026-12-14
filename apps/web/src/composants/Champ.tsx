import { useId, type ReactNode } from "react";

/** Champ de formulaire avec libellé, mention obligatoire et aide accessible. */
export function Champ(props: {
  libelle: string;
  requis?: boolean;
  large?: boolean;
  aide?: string | null;
  aideErreur?: boolean;
  classe?: string;
  children: (id: string, idAide: string | undefined) => ReactNode;
}) {
  const id = useId();
  const idAide = props.aide ? `${id}-aide` : undefined;
  return (
    <div className={`champ${props.large ? " large" : ""}${props.classe ? ` ${props.classe}` : ""}`}>
      <label htmlFor={id}>
        {props.libelle}
        {props.requis && <span className="requis"> *</span>}
      </label>
      {props.children(id, idAide)}
      {props.aide && (
        <small id={idAide} className={props.aideErreur ? "aide erreur" : "aide"} aria-live="polite">
          {props.aide}
        </small>
      )}
    </div>
  );
}
