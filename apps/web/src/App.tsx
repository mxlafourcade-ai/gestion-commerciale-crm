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
import { EcranConnexion, EcranInitialisation, EcranMotDePasseObligatoire, PageMonMotDePasse } from "./pages/Connexion";
import { PageUtilisateurs } from "./pages/Utilisateurs";
import { PageComptabilite } from "./pages/Comptabilite";
import { PageParametrageComptable } from "./pages/ParametrageComptable";
import { TableauBordCrm } from "./pages/crm/TableauBordCrm";
import { ListeOpportunites } from "./pages/crm/ListeOpportunites";
import { FicheOpportunite } from "./pages/crm/FicheOpportunite";
import { EditeurActivite } from "./pages/crm/EditeurActivite";
import { RendezVousAssiste } from "./pages/crm/RendezVousAssiste";
import { SuiviClient } from "./pages/crm/SuiviClient";
import { AgendaOutlook } from "./pages/crm/AgendaOutlook";
import { ParametresMicrosoft } from "./pages/ParametresMicrosoft";
import { EnvoiAudiosEnAttente } from "./composants/EnvoiAudio";
import { FournisseurSession, useSession } from "./composants/Session";
import { MenuUtilisateur } from "./composants/MenuUtilisateur";
import { droitPourPage } from "./utils/droits";

/** Choisit l'écran selon l'état de connexion : premier compte, connexion, mot de passe à changer, ou l'application. */
export function App() {
  return (
    <FournisseurSession
      rendu={({ phase, recharger, session }) => {
        if (phase.type === "chargement") return <p className="discret ecran-attente">Chargement…</p>;
        if (phase.type === "injoignable")
          return (
            <main className="ecran-accueil">
              <div className="carte-accueil">
                <h1>Serveur injoignable</h1>
                <p className="alerte erreur">{phase.message}</p>
                <button type="button" className="bouton principal" onClick={() => void recharger()}>
                  Réessayer
                </button>
              </div>
            </main>
          );
        const { etat, message } = phase;
        if (!etat.initialise) return <EcranInitialisation onCree={recharger} />;
        if (!session) return <EcranConnexion message={message} onConnecte={recharger} />;
        if (session.utilisateur.doitChangerMotDePasse)
          return <EcranMotDePasseObligatoire nom={session.utilisateur.nom} identifiant={session.utilisateur.identifiant} onChange={recharger} onDeconnexion={() => void session.deconnecter()} />;
        return <Application />;
      }}
    />
  );
}

/** Page affichée quand l'utilisateur ouvre une adresse pour laquelle il n'a pas le droit. */
function AccesRefuse({ droit }: { droit: string }) {
  const { libellesDroits } = useSession();
  return (
    <section className="acces-refuse">
      <h1>Accès refusé</h1>
      <p className="alerte erreur" role="alert">
        Vous n'avez pas le droit « {libellesDroits[droit] ?? droit} ». Demandez-le à un administrateur si vous en avez besoin.
      </p>
      <p>
        <Link to="/clients">Retour aux clients</Link>
      </p>
    </section>
  );
}

function Application() {
  const { pathname } = useLocation();
  const { peut } = useSession();
  const facturesActif = pathname.startsWith("/factures") || pathname.startsWith("/avoirs");
  const droitPage = droitPourPage(pathname);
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
          {peut("clients") && <NavLink to="/clients/import">Import</NavLink>}
          <NavLink to="/crm">CRM</NavLink>
          <NavLink to="/articles">Articles</NavLink>
          <NavLink to="/devis">Devis</NavLink>
          <NavLink to="/commandes">Commandes</NavLink>
          <NavLink to="/preparations">Préparations</NavLink>
          <NavLink to="/stock">Stock</NavLink>
          <NavLink to="/factures" className={() => (facturesActif ? "active" : undefined)}>
            Factures
          </NavLink>
          <NavLink to="/reglements">Règlements</NavLink>
          {peut("comptabilite") && <NavLink to="/comptabilite">Comptabilité</NavLink>}
        </nav>
        <MenuUtilisateur />
      </header>
      <EnvoiAudiosEnAttente />
      <main className="contenu">
        {droitPage && !peut(droitPage) ? (
          <AccesRefuse droit={droitPage} />
        ) : (
          <Routes>
            <Route path="/" element={<Navigate to="/clients" replace />} />
            <Route path="/clients" element={<ListeClients />} />
            <Route path="/clients/nouveau" element={<FicheClient />} />
            <Route path="/clients/import" element={<ImportClients />} />
            <Route path="/clients/:id" element={<FicheClient />} />
            <Route path="/clients/:id/suivi" element={<SuiviClient />} />
            <Route path="/crm" element={<TableauBordCrm />} />
            <Route path="/crm/opportunites" element={<ListeOpportunites />} />
            <Route path="/crm/agenda" element={<AgendaOutlook />} />
            <Route path="/crm/opportunites/nouvelle" element={<FicheOpportunite />} />
            <Route path="/crm/opportunites/:id" element={<FicheOpportunite />} />
            <Route path="/crm/activites/nouvelle" element={<EditeurActivite />} />
            <Route path="/crm/activites/:id" element={<EditeurActivite />} />
            <Route path="/crm/rdv/:id" element={<RendezVousAssiste />} />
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
            <Route path="/parametres/microsoft" element={<ParametresMicrosoft />} />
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
            <Route path="/utilisateurs" element={<PageUtilisateurs />} />
            <Route path="/mon-mot-de-passe" element={<PageMonMotDePasseConnecte />} />
            <Route path="/comptabilite" element={<PageComptabilite />} />
            <Route path="/comptabilite/parametres" element={<PageParametrageComptable />} />
            <Route path="*" element={<p>Page introuvable. <Link to="/clients">Retour aux clients</Link></p>} />
          </Routes>
        )}
      </main>
    </>
  );
}

function PageMonMotDePasseConnecte() {
  return <PageMonMotDePasse identifiant={useSession().utilisateur.identifiant} />;
}
