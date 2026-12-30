export const METRO_COORDS = {
  "Lyon": [45.764043, 4.835659],
  "Paris": [48.856614, 2.352222],
  "Marseille": [43.296482, 5.36978],
  "Bordeaux": [44.837789, -0.57918],
  "Toulouse": [43.604652, 1.444209],
  "Nantes": [47.218371, -1.553621],
  "Lille": [50.62925, 3.057256],
  "Nice": [43.710173, 7.261953],
  "Strasbourg": [48.573405, 7.752111],
  "Montpellier": [43.610769, 3.876716],
  "Rennes": [48.117266, -1.677793],
  "Grenoble": [45.188529, 5.724524],
  "Rouen": [49.443232, 1.099971],
  "Brest": [48.390394, -4.486076],
  "Nancy": [48.692054, 6.184417],
  "Dijon": [47.322047, 5.04148],
  "Orléans": [47.902964, 1.909251],
  "Saint-Etienne": [45.439695, 4.387178],
  "Clermont": [45.777222, 3.087025],
  "Tours": [47.394144, 0.68484],
  "Metz": [49.119308, 6.175715],
  "Toulon": [43.124228, 5.928523]
};

export const getCoordsForMetro = (name) => {
  if (!name) return null;
  const clean = name.toLowerCase()
    .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // remove accents
    .replace(/[^a-z0-9]/g, " "); // replace non-alphanumeric with spaces
  
  const match = Object.keys(METRO_COORDS).find(key => {
    const cleanKey = key.toLowerCase()
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]/g, " ");
    return clean.includes(cleanKey) || cleanKey.includes(clean);
  });
  return match ? METRO_COORDS[match] : null;
};

