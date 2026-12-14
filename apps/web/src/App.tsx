import { Link, NavLink, Navigate, Route, Routes } from "react-router";
import { ListeClients } from "./pages/ListeClients";
import { FicheClient } from "./pages/FicheClient";
import { ImportClients } from "./pages/ImportClients";
import { ListeArticles } from "./pages/ListeArticles";
import { FicheArticle } from "./pages/FicheArticle";
import { AssistantArticle } from "./pages/AssistantArticle";
import { ListePieces } from "./pages/ListePieces";
import { PagePiece } from "./pages/EditeurPiece";
import { ImpressionPiece } from "./pages/ImpressionPiece";

export function App() {
  return (
    <>
      <header className="entete">
        <Link to="/clients" className="marque">
          Gestion commerciale
        </Link>
        <nav>
          <NavLink to="/clients" end>
            Clients
          </NavLink>
          <NavLink to="/clients/import">Import</NavLink>
          <NavLink to="/articles">Articles</NavLink>
          <NavLink to="/devis">Devis</NavLink>
          <NavLink to="/commandes">Commandes</NavLink>
        </nav>
      </header>
      <main className="contenu">
        <Routes>
          <Route path="/" element={<Navigate to="/clients" replace />} />
          <Route path="/clients" element={<ListeClients />} />
          <Route path="/clients/nouveau" element={<FicheClient />} />
          <Route path="/clients/import" element={<ImportClients />} />
          <Route path="/clients/:id" element={<FicheClient />} />
          <Route path="/articles" element={<ListeArticles />} />
          <Route path="/articles/nouveau" element={<FicheArticle />} />
          <Route path="/articles/assistant" element={<AssistantArticle />} />
          <Route path="/articles/:id" element={<FicheArticle />} />
          <Route path="/devis" element={<ListePieces key="devis" type="DEVIS" />} />
          <Route path="/devis/nouveau" element={<PagePiece type="DEVIS" />} />
          <Route path="/devis/:id" element={<PagePiece type="DEVIS" />} />
          <Route path="/commandes" element={<ListePieces key="commandes" type="COMMANDE" />} />
          <Route path="/commandes/:id" element={<PagePiece type="COMMANDE" />} />
          <Route path="/pieces/:id/impression" element={<ImpressionPiece />} />
          <Route path="*" element={<p>Page introuvable. <Link to="/clients">Retour aux clients</Link></p>} />
        </Routes>
      </main>
    </>
  );
}
