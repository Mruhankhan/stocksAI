// 2024 annual container lifts (million TEU), separately scaled from oil flows.
const cargo={
  NOOSL:['Passenger · Freight','Port at the northern end of the Oslofjord.'],
  FIHEL:['Passenger · Freight','Gulf of Finland ferry and freight gateway.'],
  FITKU:['Passenger · Freight','Ferry routes through the Archipelago Sea toward Sweden.'],
  FIOUL:['Freight','Northern Gulf of Bothnia cargo port.'],
  CNSHA:['Container · Dry bulk','Yangtze River gateway to East Asian manufacturing.',51.51],
  SGSIN:['Container · Refined fuels · LNG','Transshipment and bunkering hub at the eastern exit of Malacca.',41.12],
  NLRTM:['Crude · LNG · Container','North Sea gateway to the Rhine industrial corridor.',13.82],
  USHOU:['Container · Refined fuels','Houston Ship Channel connects Gulf petrochemical plants to export terminals.',4.14],
  BRSSZ:['Dry bulk · Container','Atlantic outlet for Brazilian sugar, coffee and soy exports.',5.4],
  SARTA:['Crude · Refined fuels','Eastern Saudi oil terminal dependent on Gulf tanker access.'],
  KRPUS:['Container','Korean transshipment hub on Northeast Asian feeder networks.',24.4],
  CNTAO:['Dry bulk · Container','Yellow Sea gateway for coastal manufacturing and ore imports.',30.85],
  AEJEA:['Container','Dubai logistics hub serving Gulf feeder routes.',15.62],
  USLAX:['Container','Pacific gateway connecting Asian exporters to US rail networks.'],
  USNYC:['Container','Atlantic gateway to the northeastern US.'],
  BEANR:['Container · Chemicals','Scheldt terminals serve European chemical producers. Volume covers Antwerp-Bruges.',13.53],
  DEHAM:['Container','Elbe gateway to German rail and inland markets.'],
  INNSA:['Container','Nhava Sheva serves the western Indian industrial belt.',7.05],
  INMAA:['Container · Vehicles','Bay of Bengal gateway for southern Indian manufacturers.'],
  EGPSD:['Container','Mediterranean entrance to the Suez Canal.'],
  PABLB:['Container','Pacific transfer point at the Panama Canal.'],
  PAONX:['Container','Caribbean gateway to the Panama Canal.']
};
// EIA Table 1, 2024 mean million barrels/day. Panama uses the fiscal year.
const flows={
  'Strait of Hormuz':[20.7,'Crude · LNG','Gulf exports reach the Arabian Sea here. About 20% of global LNG trade passed through in 2024.'],
  'Suez Canal':[4.8,'Crude · Container','Mediterranean connection to the Red Sea. Oil volume includes the SUMED pipeline.'],
  'Strait of Malacca':[22.5,'Crude · LNG · Container','Indian Ocean link to Singapore and East Asian supply chains.'],
  'Bab el-Mandeb':[4.1,'Crude · Container','Southern gateway between the Red Sea and Gulf of Aden.'],
  'Cape of Good Hope':[9.3,'Crude · Container','Longer Atlantic–Indian Ocean alternative to Suez.'],
  'Turkish Straits':[3.6,'Crude · Dry bulk','Black Sea outlet to the Mediterranean. Oil measured at the Dardanelles.'],
  'Panama Canal':[2,'Refined fuels · LNG · Container','Canal linking the Atlantic and Pacific. Fiscal-year oil volume.']
};
export function describePort(port){
  const name=port.name.replace(/ (approaches|route)$/,'');
  const [oil,goods,context]=flows[name]||[];
  const [types,overview,teu]=cargo[port.locode]||[];
  const volume=oil?oil+'M bbl/day · '+(oil/79.7*100).toFixed(1)+'% of maritime oil trade':
    teu?teu+'M TEU':'Throughput unavailable';
  return {...port,name,types:types||goods,overview:overview||context,
    weight:Math.sqrt(oil?oil/22.5:(teu||0)/51.51),volume,
    source:oil?'https://www.eia.gov/international/analysis/special-topics/World_Oil_Transit_Chokepoints':
      port.locode==='INNSA'?'https://www.jnport.gov.in/uploads/media_center/1/520/JNPA_Calendar_Year_2024_Performance.pdf':
      port.locode==='USHOU'?'https://porthouston.com/wp-content/uploads/2025/01/Port-Houston-Record-Breaking-Volume-in-2024.pdf':
      port.locode==='BRSSZ'?'https://www.transnav.eu/files/Hindcasting_of_Extreme_Wave_Storms_in_the_Fairway_of_Port_of_Santos_%28Brazil%29_Over_the_Last_Eighty_Years,1502.pdf':
      teu?'https://porteconomicsmanagement.org/wp-content/uploads/Map-TEU-Throughput-2024.pdf':null};
}
