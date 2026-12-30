import { useEcowatt } from '../../hooks/useEcowatt';
import { useAppContext } from '../../context/AppContext';

const labels = { 0: 'Bas carbone', 1: 'Normal', 2: 'Tendu', 3: 'Critique' };
const formatDate = date => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'medium' }).format(new Date(date + 'T12:00:00Z'));

export default function EcowattBadge() {
  const { selectedRegion } = useAppContext();
  const { data, isLoading } = useEcowatt();
  const historical = data?.historical;
  const isCorsica = selectedRegion === '94';

  return (
    <section aria-label="Signal EcoWatt RTE" style={{ fontSize: 12, padding: 8, lineHeight: 1.5 }}>
      <h3 style={{ margin: '0 0 8px', fontSize: 13 }}>{isCorsica ? 'eCorsicaWatt' : 'Signal EcoWatt RTE'}</h3>
      <p role="status" style={{ color: '#cbd5e1', margin: '0 0 8px' }}>
        {isLoading ? 'Chargement du signal…' : 'Signal actuel indisponible'}
      </p>
      {isCorsica ? (
        <p>La Corse dispose de son propre dispositif d’alerte, distinct d’EcoWatt national.</p>
      ) : (
        <>
          <p>La source publique sans clé API est historique. Elle ne permet pas de confirmer la situation actuelle du réseau.</p>
          {historical?.date && labels[historical.level] && (
            <p>Historique national du {formatDate(historical.date)} : {labels[historical.level]}. Ce n’est pas une consigne actuelle.</p>
          )}
          <a href="https://www.monecowatt.fr/" target="_blank" rel="noreferrer">Consulter le signal officiel actuel</a>
        </>
      )}
    </section>
  );
}
