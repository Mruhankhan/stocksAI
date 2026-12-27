# Maritime map data and deployment

Leaflet renders a darkened OpenStreetMap raster layer. The bundled Natural Earth coastline remains underneath when tiles fail. Keep the visible attribution and the normal browser referrer. Follow the [OpenStreetMap tile policy](https://operations.osmfoundation.org/policies/tiles/) and use a dedicated provider for high-volume deployments. Set the optional browser-visible, domain-restricted VITE_CARTO_BASEMAP_KEY at build time for [CARTO Dark Matter](https://docs.carto.com/faqs/carto-basemaps). Never put private market or AIS credentials in Vite variables.

## Routes and locations

- public/shipping-lanes.geojson is an unchanged copy of Shipping_Lanes_v1.geojson from [Shipping Lanes by newzealandpaul](https://github.com/newzealandpaul/Shipping-Lanes), digitized from the October 2012 World Oceans map. The author specifies a custom [Attribution-ShareAlike 4.0](https://creativecommons.org/licenses/by-sa/4.0/) license excluding Statista. Retain that notice and the dataset's license separately from the application code. The visual intensity encodes Major, Middle and Minor route classes. It does not measure vessel counts.
- Port and chokepoint markers use separate scales. Port sizes use reported 2024 million TEU from [World’s Major Container Ports](https://porteconomicsmanagement.org/wp-content/uploads/Map-TEU-Throughput-2024.pdf), [Port Houston](https://porthouston.com/wp-content/uploads/2025/01/Port-Houston-Record-Breaking-Volume-in-2024.pdf), [JNPA](https://www.jnport.gov.in/uploads/media_center/1/520/JNPA_Calendar_Year_2024_Performance.pdf) and the Santos source linked in the drawer. Small unweighted markers indicate missing comparable throughput.
- Chokepoint sizes use the 2024 column of [EIA World Oil Transit Chokepoints, Table 1](https://www.eia.gov/international/analysis/special-topics/World_Oil_Transit_Chokepoints). Percentages divide daily oil flow by 79.7 million barrels per day of world maritime oil trade. Routes overlap, so shares must not be summed. Suez includes SUMED. Panama uses a fiscal year. The [Hormuz LNG share](https://www.eia.gov/todayinenergy/detail.php?id=65584) is a separate measure.

## Live layers

The existing server-side AISSTREAM_API_KEY enables the AISstream adapter where the persistent backend is running. The map reads /api/ais/status and /api/ais/positions and displays the latest per-MMSI session tracks. Another AIS vendor needs a backend adapter producing the same position schema. Demo vessels are opt-in and excluded from observed counts. Vessel proximity cannot establish whether a passage is open or closed. No operational-status feed is configured.

Linked markets reuse the existing summary provider chain. Source availability, delay and symbol coverage vary. No quote is synthesized when a symbol is unavailable.
