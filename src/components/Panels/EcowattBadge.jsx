import { useState } from 'react';
import { useEcowatt } from '../../hooks/useEcowatt';
import { useAppContext } from '../../context/AppContext';

const labels = { 0: 'Bas carbone', 1: 'Normal', 2: 'Tendu', 3: 'Critique' };
const formatDate = date => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'medium' }).format(new Date(date + 'T12:00:00Z'));

export default function EcowattBadge() {
  const { selectedRegion } = useAppContext();
  const { data, isLoading } = useEcowatt();
  const [widgetLoaded, setWidgetLoaded] = useState(false);
  const historical = data?.historical;
  const isCorsica = selectedRegion === '94';

  return (
    <section aria-label="Signal EcoWatt RTE" style={{ fontSize: 12, padding: 8, lineHeight: 1.5 }}>
      <h3 style={{ margin: '0 0 8px', fontSize: 13 }}>{isCorsica ? 'eCorsicaWatt' : 'Signal EcoWatt RTE'}</h3>
      <p role="status" style={{ color: '#cbd5e1', margin: '0 0 8px' }}>
        {isLoading ? 'Chargement du signal…' : 'Signal actuel indisponible via notre API'}
      </p>
      {isCorsica ? (
        <p>La Corse dispose de son propre dispositif d’alerte, distinct d’EcoWatt national.</p>
      ) : (
        <>
          <p>La source publique sans clé API est historique (J−1). Aucune donnée machine actuelle n’est disponible sans accès OAuth RTE.</p>
          {historical?.date && labels[historical.level] && (
            <p>Historique national du {formatDate(historical.date)} : {labels[historical.level]}. Ce n’est pas une consigne actuelle.</p>
          )}
          {!widgetLoaded ? (
            <div style={{ margin: '8px 0', padding: 8, border: '1px solid var(--border-light)', borderRadius: 8, background: 'rgba(255,255,255,0.02)' }}>
              <p style={{ margin: '0 0 8px', fontSize: 11, color: '#cbd5e1' }}>
                Confidentialité : par défaut, aucun contenu de ce widget n’est chargé. En affichant le widget officiel RTE / ADEME, votre navigateur contactera directement monecowatt.fr.
              </p>
              <button
                type="button"
                onClick={() => setWidgetLoaded(true)}
                style={{
                  width: '100%',
                  background: 'rgba(96, 165, 250, 0.14)',
                  border: '1px solid rgba(96, 165, 250, 0.4)',
                  borderRadius: 6,
                  color: '#f8fafc',
                  padding: '6px 10px',
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Charger le widget officiel EcoWatt (RTE / ADEME)
              </button>
            </div>
          ) : (
            <div style={{ margin: '8px 0' }}>
              <button type="button" onClick={() => setWidgetLoaded(false)}>Masquer le widget</button>
              <iframe
                src="https://www.monecowatt.fr/widget-home/"
                title="Widget officiel EcoWatt (RTE / ADEME)"
                aria-label="Widget officiel EcoWatt RTE / ADEME"
                referrerPolicy="no-referrer"
                loading="lazy"
                style={{
                  width: '100%',
                  maxWidth: '100%',
                  height: 'clamp(240px, 32vh, 340px)',
                  minHeight: 240,
                  border: '1px solid var(--border-light)',
                  borderRadius: 8,
                  background: '#ffffff',
                  display: 'block',
                }}
              />
            </div>
          )}
          <a href="https://www.monecowatt.fr/" target="_blank" rel="noreferrer noopener" style={{ display: 'inline-block', marginTop: 4 }}>
            Consulter le signal officiel actuel sur monecowatt.fr
          </a>
        </>
      )}
    </section>
  );
}
