import { Link, NavLink, Navigate, Route, Routes, useLocation } from "react-router";
import { ListeClients } from "./pages/ListeClients";
import { FicheClient } from "./pages/FicheClient";
import { ImportClients } from "./pages/ImportClients";
import { ListeArticles } from "./pages/ListeArticles";
import { FicheArticle } from "./pages/FicheArticle";
import { AssistantArticle } from "./pages/AssistantArticle";
import { ListePieces } from "./pages/ListePieces";
import { PagePiece } from "./pages/EditeurPiece";
import { ImpressionPiece } from "./pages/ImpressionPiece";
import { PageStock } from "./pages/PageStock";
import { StockArticle } from "./pages/StockArticle";
import { OperationStock } from "./pages/OperationStock";
import { Inventaire } from "./pages/Inventaire";
import { RechercheSeries } from "./pages/RechercheSeries";
import { ListePreparations } from "./pages/ListePreparations";
import { PagePreparation } from "./pages/PagePreparation";
import { ImpressionPreparation } from "./pages/ImpressionPreparation";
import { ListeFactures } from "./pages/ListeFactures";
import { PageReglements } from "./pages/PageReglements";
import { ParametresSociete } from "./pages/ParametresSociete";

export function App() {
  const { pathname } = useLocation();
  const facturesActif = pathname.startsWith("/factures") || pathname.startsWith("/avoirs");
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
          <NavLink to="/preparations">Préparations</NavLink>
          <NavLink to="/stock">Stock</NavLink>
          <NavLink to="/factures" className={() => (facturesActif ? "active" : undefined)}>
            Factures
          </NavLink>
          <NavLink to="/reglements">Règlements</NavLink>
        </nav>
        <NavLink to="/parametres/societe" className="lien-parametres" title="Coordonnées de votre société (en-tête des pièces)">
          Société
        </NavLink>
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
          <Route path="/factures" element={<ListeFactures key="factures" type="FACTURE" />} />
          <Route path="/factures/nouvelle" element={<PagePiece type="FACTURE" />} />
          <Route path="/factures/:id" element={<PagePiece type="FACTURE" />} />
          <Route path="/avoirs" element={<ListeFactures key="avoirs" type="AVOIR" />} />
          <Route path="/avoirs/:id" element={<PagePiece type="AVOIR" />} />
          <Route path="/reglements" element={<PageReglements />} />
          <Route path="/parametres/societe" element={<ParametresSociete />} />
          <Route path="/pieces/:id/impression" element={<ImpressionPiece />} />
          <Route path="/stock" element={<PageStock />} />
          <Route path="/stock/articles/:id" element={<StockArticle />} />
          <Route path="/stock/reception" element={<OperationStock key="reception" type="reception" />} />
          <Route path="/stock/sortie" element={<OperationStock key="sortie" type="sortie" />} />
          <Route path="/stock/retour" element={<OperationStock key="retour" type="retour" />} />
          <Route path="/stock/transfert" element={<OperationStock key="transfert" type="transfert" />} />
          <Route path="/stock/inventaire" element={<Inventaire />} />
          <Route path="/stock/series" element={<RechercheSeries />} />
          <Route path="/preparations" element={<ListePreparations />} />
          <Route path="/preparations/:id" element={<PagePreparation />} />
          <Route path="/preparations/:id/bon-de-preparation" element={<ImpressionPreparation key="preparation" doc="preparation" />} />
          <Route path="/preparations/:id/bon-de-livraison" element={<ImpressionPreparation key="livraison" doc="livraison" />} />
          <Route path="*" element={<p>Page introuvable. <Link to="/clients">Retour aux clients</Link></p>} />
        </Routes>
      </main>
    </>
  );
}
