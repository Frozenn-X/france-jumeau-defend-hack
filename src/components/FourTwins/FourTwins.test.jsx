
import {describe,it,expect} from 'vitest';
import {render,screen,fireEvent,within,cleanup} from '@testing-library/react';
import {afterEach} from 'vitest';
import {FourTwinsLab} from './FourTwins.jsx';

afterEach(cleanup);
const session={anchor:'2026-12-31T12:00:00.000Z',rows:[]};
describe('Scenario Lab : parcours accessible',()=>{
 it('ne fabrique pas une mesure de référence et demande un choix de démonstration explicite',()=>{
  render(<FourTwinsLab session={session} onClose={()=>{}}/>);
  expect(screen.getByText(/0 sur .* intervalles avec bilan complet/)).toBeInTheDocument();
  expect(screen.queryByText(/Source : Hypothèse pédagogique/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:'Démonstration hypothétique'}));
  expect(screen.getByText(/Source : Hypothèse pédagogique/)).toBeInTheDocument();
  expect(screen.getByText(/48 sur 48 intervalles avec bilan complet/)).toBeInTheDocument();
 });
 it('change les modèles, la scène et la puissance sur les mêmes paramètres',()=>{
  render(<FourTwinsLab session={session} onClose={()=>{}}/>);
  fireEvent.click(screen.getByRole('button',{name:'Démonstration hypothétique'}));
  fireEvent.click(screen.getByRole('button',{name:'Parc éolien'}));
  const result=screen.getByTestId('ft-asset-output');
  expect(result).not.toHaveTextContent(/^0 MW$/);
  fireEvent.change(screen.getByRole('slider',{name:'Vitesse du vent'}),{target:{value:'0'}});
  expect(result).toHaveTextContent('0 MW');
  fireEvent.click(screen.getByRole('button',{name:'Champ solaire'}));
  fireEvent.change(screen.getByRole('slider',{name:'Irradiation dans le plan'}),{target:{value:'0'}});
  expect(result).toHaveTextContent('0 MW');
  fireEvent.click(screen.getByRole('button',{name:'Centrale nucléaire'}));
  fireEvent.change(screen.getByRole('slider',{name:'Disponibilité hypothétique'}),{target:{value:'50'}});
  expect(result.textContent.replace(/\s/g,'')).toBe('1750MW');
  fireEvent.click(screen.getByRole('button',{name:'Barrage hydraulique'}));
  expect(screen.getByRole('slider',{name:'Volume utilisable'})).toBeInTheDocument();
  fireEvent.change(screen.getByRole("slider",{name:"Volume utilisable"}),{target:{value:"0"}});
  fireEvent.change(screen.getByRole("slider",{name:"Débit entrant"}),{target:{value:"0"}});
  expect(result).toHaveTextContent("0 MW");
  expect(screen.queryByTestId("ft-water-volume")).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole("slider",{name:"Volume utilisable"}),{target:{value:"1"}});
  fireEvent.change(screen.getByRole("slider",{name:"Remplissage initial"}),{target:{value:"100"}});
  expect(result).not.toHaveTextContent(/^0 MW$/);
  fireEvent.change(screen.getByRole("slider",{name:"Instant UTC"}),{target:{value:"47"}});
  expect(result).toHaveTextContent("0 MW");
  expect(screen.queryByTestId("ft-water-volume")).not.toBeInTheDocument();
 });
 it('permet le replay, horizon 48 h et le focus des explications',()=>{
  render(<FourTwinsLab session={session} onClose={()=>{}}/>);
  fireEvent.click(screen.getByRole('button',{name:'Démonstration hypothétique'}));
  fireEvent.click(screen.getByRole('button',{name:'48 h'}));
  const playback=screen.getByRole('slider',{name:'Instant UTC'});
  expect(playback).toHaveAttribute('max','95');
  fireEvent.change(playback,{target:{value:'95'}});
  expect(screen.getByRole('button',{name:'Instant suivant'})).toBeDisabled();
  const legend=screen.getByRole('group',{name:'Étapes de conversion'});
  fireEvent.click(within(legend).getByRole('button',{name:/Turbine/}));
  expect(within(legend).getByRole('button',{name:/Turbine/})).toHaveAttribute('aria-pressed','true');
 });
});
