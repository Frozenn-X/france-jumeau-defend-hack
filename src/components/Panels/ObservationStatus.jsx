export default function ObservationStatus({ mode, forecasting, prediction, at, baseRecord, regional, missing, regionalTotal, nationalStatus, isLoading, hasError, live, latestCompleteAt, snapshotFetching, onComplete, onLive, compact = false }) {
  const incomplete = Object.keys(missing ?? {});
  const state = isLoading ? 'Chargement des données' : hasError ? 'Source indisponible' :
    forecasting ? prediction ? 'Prévision de consommation' : 'Prévision expirée ou indisponible' :
    !baseRecord ? 'Observation nationale absente à cet instant' :
      nationalStatus === 'stale' ? 'Observation ancienne' : 'Observation récente';
  const hasInstant = Number.isFinite(Date.parse(at));
  const dateLabel = isLoading || hasError || (!baseRecord && !prediction) ? 'Instant sélectionné' :
    mode === 'simulation' ? 'Référence RTE (simulation)' : forecasting ? 'Prévision RTE' : 'Observation RTE';
  const caution = isLoading || hasError || nationalStatus !== 'fresh' || !baseRecord || incomplete.length > 0;
  const offerComplete = live && mode !== 'simulation' && !isLoading && !hasError && baseRecord && incomplete.length > 0;
  const hasComplete = latestCompleteAt && latestCompleteAt < at;
  const sameInstantComplete = offerComplete && latestCompleteAt === at;
  return (
    <div data-testid={compact ? 'mobile-observation-status' : undefined}
      className={compact ? 'mobile-observation-status' : undefined}
      style={{ fontSize: compact ? 12 : 10, color: caution ? '#fbbf24' : '#a7f3d0', marginTop: compact ? 0 : 4 }}>
      <div role="status">
      {compact && <div>{dateLabel} : {hasInstant ? <time dateTime={at}>{new Date(at).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', timeZoneName: 'shortOffset' })} (heure de Paris)</time> : 'indisponible'}</div>}
      {state}
      {baseRecord && <> · {Object.keys(regional).length}/{regionalTotal} régions RTE au même instant (hors Corse)
        {!compact && incomplete.length > 0 && <> · Mesure absente pour {incomplete.join(', ')}</>}
      </>}
      {mode === 'simulation' && ' · carte régionale et flux cartographiques : observations non simulées'}
      {sameInstantComplete && <span className="complete-observation-unavailable">
        {snapshotFetching ? "Couverture en cours d’actualisation au même instant." : "Couverture complète signalée pour cet instant ; snapshot régional encore incomplet."}
      </span>}
      </div>
      {offerComplete && !sameInstantComplete && (hasComplete
        ? <button type="button" className="complete-observation-cta" onClick={() => onComplete(latestCompleteAt)}>Dernière observation complète (12/12) · <time dateTime={latestCompleteAt}>{new Date(latestCompleteAt).toLocaleString('fr-FR', { timeZone: 'Europe/Paris', timeZoneName: 'shortOffset' })}</time></button>
        : <span className="complete-observation-unavailable">Aucun instant complet disponible dans les 24 h précédant le direct.</span>)}
      {live === false && !forecasting && mode !== 'simulation' && onLive && <button type="button" className="complete-observation-cta" onClick={onLive}>Revenir au direct</button>}
    </div>
  );
}
