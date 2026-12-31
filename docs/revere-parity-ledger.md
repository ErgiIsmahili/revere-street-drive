# Revere Street View Parity Ledger

Living state machine tracking real-world Street View & Mapillary accuracy across Revere corridors.
Agents work strictly off `needs-fix` and `unverified` entries and treat `verified` entries (backed by `locked: true` in `src/data/verified-businesses.json`) as read-only unless explicitly asked to revise an address.

## Corridor Status

| Corridor Slug | Area | Status | Golden Anchor(s) | Locked Overrides | Notes |
| :--- | :--- | :--- | :--- | :---: | :--- |
| `broadway` | Broadway Civic Center & Downtown | `verified` | `broadway-city-hall` | 8 | City Hall, Fire HQ, Volare (1-story cream stucco), Santander (330 Broadway red brick facing street), 334/333/325 Broadway retail strips, and Murray's Tavern (118-122 Broadway) verified against Mapillary & locked. North of CVS: see "Upper Broadway" below; the rest of the street: "Broadway and Beach Street, End to End". |
| `northgate` | Squire Rd / Northgate Shopping Center | `verified` | `northgate-squire-rd` | 11 | McDonald's, Taco Bell, Popeyes, Market Basket, IHOP, Wendy's, Sunoco (15 Squire Rd), and Speedway (630 Squire Rd) verified & locked (0 facing outliers). The shop row, Planet Fitness and Firestone follow the leasing plan of July 2025. |
| `shirley-ave` | Shirley Avenue Commercial Strip | `verified` | `shirley-ave` | 4 | Esquite (192-196), Elks Lodge (198, 2-story red brick), Ocean Liquor / Dry Cleaners (202-210, lowered from 11.8m to 4.8m), and south brick retail strip (195) verified against Mapillary & locked. |
| `wonderland` | Wonderland Plaza · Ocean Ave · Blue Line | `verified` | `wonderland-plaza` | 2 | State Police Troop A-5 & SpringHill Suites locked; skybridge, clock & Dryft plaza anchored. |
| `revere-beach` | Revere Beach Blvd · Oak Island | `verified` | `revere-beach-blvd`, `kellys-oak-island` | 1 | Kelly's Roast Beef (`410 Revere Beach Blvd`) facing aligned east-southeast toward boulevard (`f=1.06`) & locked. |
| `vfw-everett` | VFW Pkwy / Everett St / American Legion Hwy | `verified` | — | 2 | Rodeway Inn (309 American Legion Hwy, flipped 180° to 2-story red-brick motel facing highway) & Pizza Hut (5 Everett St) verified against Mapillary & locked. |
| `beach-st` | Beach Street & Civic Core | `photo-matched` | — | 3 | Public Library, First Congregational Church and First Baptist Church locked; the stretch from Pleasant St to Eustis St matched to photos, see "Beach Street"; the rest of the street too, see "Broadway and Beach Street, End to End". |
| `beachmont` | Beachmont · Short Beach · Bennington St | `photo-matched` | — | 1 | The former Mary T. Ronan School (`154 Bradstreet Ave`, senior housing) facing fixed & locked, with a model of its own, see "Schools"; Beachmont Square (Winthrop Ave and Bennington St) matched to city photos, see "Beachmont Square". The rest of the corridor uses city records without photos. |
| `central-revere` | Garfield Ave · Central Revere | `photo-matched` | — | 1 | Garfield School and 64 homes around it matched to photos, see "Around the Garfield School". The rest of the corridor uses city records without photos. |
| `point-of-pines` | Point of Pines · Lynnway | `photo-matched` | `point-of-pines` | 1 | Fire station, yacht club, day center, church hall and 37 homes on Rice Ave and Witherbee Ave matched to photos, see "Point of Pines". The other avenues use city records without photos. |

---

## Residential Streets (homes, ground and roads)

| Area | Status | What was matched | Where |
| :--- | :--- | :--- | :--- |
| Shawmut St (26 homes) | `matched to photos` | Shape, roof, storeys, siding color, entry, stairs, window rows, dormers, fences | `src/data/houseSpecs.json` |
| Fernwood Ave (34 homes) | `matched to photos` | Same | `src/data/houseSpecs.json` |
| Mountain Ave from School St to A St (45 homes), School St from Beach St to Mountain Ave (17), Sagamore St by Shawmut St (8), Winthrop Ave from Broadway to past the Immaculate Conception School (37 homes, a shop, the senior center) | `matched to photos` | Same; see "The Way to Hill Park" | `src/data/houseSpecs.json`, `src/data/blockSpecs.json` |
| Vane St (105 homes), Fenno St (101), Crescent Ave (98), Reservoir Ave (97), Proctor Ave (97) | `matched to photos` | Same. Open: only buildings without a photo. |
| Tedford Ave (15), Roland Rd (30), Campbell Ave (62), Harris St (59), Warren St (61), Oakwood Ave (66), Ridge Rd (62), Lincoln St (92), Prospect Ave (85), Bellingham Ave (87), Suffolk Ave (74), Rumney Rd (69), Arnold St (60), Pearl Ave (67), Beach St (all but 8) | `matched to photos` | Same source, December 28, 2026. Open on Beach St: a new corner building at North Shore Rd (the city's photo still shows the old sub shop), a two-family house without a photo, garages and rear houses. |
| Park Ave (151 of 161), Washington Ave (109 of 127), Endicott Ave (96 of 100), Hichborn St (52 of 56), Crest Ave (48 of 55), North Shore Rd (163 of 188), Mountain Ave (181 of 196) | `matched to photos` | Same source, December 28, 2026. Open: rear houses and garages without a photo of their own, lots that are being built on, and a parking yard on Park Ave whose old outline is no longer drawn. |
| Broadsound Ave (44 of 53), Fenley St (47 of 51), Cushman Ave (39 of 49), Newman St (46 of 48), Taft St (41 of 47), Vinal St (41 of 46), Gore Rd (41 of 45), Larkin St (39 of 45), Derby Rd (42 of 44), Florence Ave (39 of 44), Orvis Rd (38 of 43), Sigourney St (37 of 42), Eastern Ave (41 of 41), Keayne St (39 of 41), Winthrop Pkwy (36 of 41), Patriot Pkwy (38 of 40), Cummings Ave (38 of 40), Grand View Ave (37 of 40), Arcadia St (35 of 40), Augustus St (34 of 38) | `matched to photos` | Same source, December 28, 2026. Open: rear houses, garages and a few homes without a photo of their own. |
| Rand St (32 of 38), Geneva St (38 of 38), Salem St (27 of 34), Gage Ave (29 of 34), Beachland Ave (31 of 34), Pitcairn St (31 of 33), Davis St (31 of 33), Sumner St (27 of 32), Tapley Ave (29 of 31), Constitution Ave (23 of 31), Steeple St (29 of 30), Arlington Ave (27 of 30), Delano Ave (27 of 30), Alden Ave (29 of 30), Bay Rd (19 of 30), Bates St (28 of 30), Fowler Ave (25 of 30), Hutchinson St (17 of 29), Morris St (21 of 30), Dale St (28 of 29), Payson St (27 of 29), Bickford Ave (24 of 29), Franklin Ave (27 of 29), East Mountain Ave (28 of 28) | `matched to photos` | Same source, December 28, 2026. Open: the odd side of Hutchinson St, parts of Bay Rd and Morris St that the city's database does not list, rear houses and garages. |
| Rose St (11 of 25), Lynn St (15 of 25), Revere Beach Blvd (79 of 117), Chamberlain Ave (18 of 24), Pomona St (28 of 35), Eustis St (30 of 37), Cary Ave (21 of 26), Franklin St (23 of 28), Essex St (20 of 24), Barrett St (22 of 26), Beach Rd (19 of 22), Butler St (19 of 22), Lambert St (19 of 22), Grover St (21 of 24), Sargent St (21 of 24), Oak Island St (21 of 24), Stark Ave (24 of 27), Olive St (24 of 27), Victoria St (24 of 27), Thurlow Ave (21 of 23), Carleton St (21 of 23), Clark Rd (21 of 23), Bosson St (21 of 23), Savage St (24 of 26), High St (24 of 26), Graves Rd (23 of 25), North Ave (23 of 25), Sewall St (23 of 25), Neponset St (22 of 24), Revere Beach Pkwy (83 of 89), Pemberton St (41 of 44), Ambrose St (26 of 28), Atlantic Ave (26 of 28), Mill St (25 of 27), Bateman Ave (25 of 27), Malden St (124 of 130), Winthrop Ave (152 of 158), Bradstreet Ave (81 of 84), South Ave (27 of 28), Howard St (27 of 28), Haddon St (27 of 28), Kingman Ave (26 of 27), Milano Ave (25 of 26), Trevalley Rd (25 of 26), Stowers St (24 of 25), Ellerton St (23 of 24), Asti Ave (22 of 23), Newbury St (22 of 23), Jarvis St (22 of 23), Centennial Ave (22 of 23), Furness St (22 of 23), Conant St (54 of 55), Jones Rd (27 of 27), Elmwood St (27 of 27), Fairfield St (27 of 27), Standish Rd (24 of 24), Goldie St (22 of 22), Randall Rd (22 of 22), Carlson Ave (22 of 22), Hauman St (22 of 22), Irving St (19 of 22), Kilburn St (20 of 22), Atwood St (22 of 22), Dedham St (22 of 22), Walnut St (20 of 22) | `matched to photos` | Same source, December 29, 2026. Open: rear houses, garages and homes that the city's database has no photo of. |
| Festa Rd (21 of 21), Adams St (17 of 21), True St (21 of 21), Genesee St (19 of 21), Cambridge St (20 of 21), Glendale St (17 of 21), Hillside Ave (17 of 21), Breedens Ln (16 of 21), Washburn Ave (19 of 21), Temple St (17 of 21), Dehon St (20 of 21), Tuscano Ave (20 of 20), Madison St (20 of 20), Summer St (17 of 20), Mills Ave (18 of 20), Woodland Rd (17 of 20), Agawam St (20 of 20), Tuttle St (18 of 19), Wentworth Rd (19 of 19), Camille Rd (19 of 19), Janvrin Ave (16 of 19), Page St (17 of 19), McKinley St (19 of 19), Roosevelt St (19 of 19), Folsom St (15 of 18), Lucia Ave (16 of 18), Cecilian Ave (18 of 18), Sullivan St (17 of 18), Clifton St (8 of 18), Union St (17 of 18), Emanuel St (17 of 18), Waite St (16 of 18), Dunn Rd (16 of 18), Hopkins St (16 of 18), Oxford Park (16 of 17), Aurelia Sylvia Dr (16 of 17), Fiske St (17 of 17), South Irving St (15 of 17), Goodwin Ave (15 of 17), Abruzzi St (16 of 17), Charger St (61 of 65), Walnut Ave (54 of 60), Cooledge St (33 of 51), Lantern Rd (47 of 50), Thornton St (41 of 47), Kimball Ave (35 of 41), Highland St (34 of 38), Dolphin Ave (33 of 36), Central Ave (28 of 38) | `matched to photos` | Same source, December 29, 2026. Open: rear houses, garages and homes that the city's database has no photo of. |
| Squire Rd (51 of 61), Rice Ave (49 of 52), Garfield Ave (44 of 48), Lee Burbank Hwy (20 of 42), Stevens St (38 of 39), Lynnway (33 of 38), School St (34 of 36), Lancaster Ave (27 of 36), Whitin Ave (31 of 34), Marshall St (32 of 33), Calumet St (29 of 31), American Legion Hwy (28 of 31), Sagamore St (26 of 30), Library St (26 of 26), Eliot Rd (21 of 26), Thorndike St (23 of 26), Pleasant St (22 of 24), Sprague St (21 of 23), Yeamans St (20 of 21), Hancock St (19 of 19), Douglas St (17 of 18), Ford St (14 of 18), Nahant Ave (16 of 18), Avalon St (18 of 18), Sweeney Ave (16 of 16), Burnett Rd (16 of 16), Oxford St (16 of 16), George Ave (16 of 16), Shurtleff St (15 of 16), Dana St (16 of 16), Francis St (14 of 16), Alice St (14 of 16), John Mooney Rd (12 of 15), Stone St (14 of 15), Sherman St (15 of 15), Amelia Pl (14 of 15), Philomena Ave (7 of 15), Dawes St (15 of 15), Caruso St (15 of 15), Case Dr (15 of 15), McClure St (11 of 15), Allston St (14 of 15), Ocean Ave (9 of 15), Curtis Rd (15 of 15), Wave Ave (14 of 15), Bryant St (14 of 15), Dix St (14 of 15), Joey Rd (15 of 15), Assunta Rd (14 of 14), Grand Ave (13 of 14), Leverett Ave (13 of 14), Putnam Rd (14 of 14), Cleveland St (13 of 14), Hawes St (14 of 14), Johnny Rd (14 of 14), Hall St (14 of 14), Harrington Ave (10 of 14), Waitt Park (11 of 13), Bruno St (13 of 13), Greentree Ln (13 of 13), Nell Rd (13 of 13), Glover Dr (13 of 13), Tuckerman St (11 of 13), Bixby St (12 of 13), Oak Island Rd (10 of 13), Franklin Pl (12 of 13), Cushing Ave (11 of 13), Flint St (9 of 13), South Hancock St (12 of 12), South Genesee St (12 of 12), Pierce St (12 of 12), Washington St (12 of 12), Wadsworth Ave (10 of 12) | `matched to photos` | Same source, December 29, 2026. Open: rear houses, garages and homes that the city's database has no photo of. |
| Ward St (11 of 14), Loomis St (12 of 12), Newhall St (11 of 12), Hyde St (11 of 12), Henry St (12 of 12), Martin St (11 of 12), Lowell St (10 of 12), Haskell Ave (10 of 11), Elm St (11 of 11), Belle Isle Ave (10 of 11), Orchard St (11 of 11), Argyle St (10 of 11), Porter Ave (11 of 11), Marshview Ter (11 of 11), Crystal Ave (11 of 11), Railroad St (6 of 10), Fenwick St (10 of 10), Harrington St (10 of 10), Wilson St (9 of 10), North Marshall St (10 of 10), Frank Ave (9 of 10), Maggi Rd (10 of 10), Sears St (10 of 10), Ensign St (9 of 10), Blaney Ct (10 of 10), Dashwood St (9 of 10), Green St (8 of 9), Ann Rd (9 of 9), Griffin St (9 of 9), Prince St (8 of 9), Lowe St (6 of 9), Cheever St (8 of 9), Linehurst Rd (7 of 9), Roughan St (9 of 9), State Rd (7 of 9), Tobin Ave (9 of 9), Beckert Ave (8 of 9), Pines Rd (8 of 9), Blanchard Ave (9 of 9), Jordan St (9 of 9), Signore Ter (9 of 9), Montfern Ave (9 of 9), Bellevue Ave (7 of 9), Jefferson Dr (9 of 9), Furlong Dr (8 of 8), Stanton Ave (8 of 8), Marble St (8 of 8), Joseph Rd (8 of 8), Spring Ave (8 of 8), Mill Street Pl (6 of 8), Oak Tree Ln (8 of 8), Overlook Ave (8 of 8), John Ave (8 of 8), Gilbert Ave (8 of 8), Blaney St (8 of 8), Belgrade St (8 of 8), Everard Ave (8 of 8), Foster St (6 of 8), Pier View Ave (8 of 8), Vera St (7 of 8), Brenton St (7 of 7), Trifone Rd (7 of 7), Richie Rd (7 of 7), Norman St (7 of 7), Eaton St (7 of 7), Elwood Pl (6 of 7), Agatha St (7 of 7), Albert Ave (5 of 7), Freeman St (7 of 7), Haith St (7 of 7), Burbank St (6 of 7), South Cambridge St (7 of 7), Griswold St (7 of 7), Wadleigh Ave (7 of 7), Floyd St (6 of 7), Caruso Ct (6 of 6), Michael Rd (6 of 6), Robert Rd (5 of 6), South Furness St (6 of 6), Washington Sq (6 of 6), River Ave (5 of 6), Lawson Ave (5 of 6), Avon St (6 of 6), Walden St (5 of 6), Pratt St (6 of 6), Gladys St (6 of 6), Beverly St (6 of 6), Burnham St (4 of 6), Rossetti St (6 of 6), Elmwood Ave (5 of 6), Charles Ave (6 of 6), Vivien St (5 of 5), Seaview Ave (5 of 5), Emmet Ter (4 of 5), Bay View St (5 of 5), Billow Ave (4 of 5), Noble St (5 of 5), Webster St (5 of 5), Archer Ave (3 of 5), York St (5 of 5), Walnut Pl (5 of 5), Raymond Rd (3 of 5), Tudor St (5 of 5), Penn St (5 of 5), Zolla Cir (5 of 5), Lawrence Rd (5 of 5), Fitzhenry Sq (5 of 5), Cushman Ter (4 of 5), Nerious Ave (4 of 5), Naples Rd (4 of 5), Loring Rd (5 of 5), Oliver Ter (5 of 5), Winthrop Pl (3 of 4), Cataldo Dr (4 of 4), Hayes Ave (4 of 4), Adams Ct (4 of 4), North St (4 of 4), Pratt Pl (4 of 4), Hasey St (4 of 4), Colonial Rd (4 of 4), Venditto Rd (4 of 4), Ocean Pier Ave (2 of 4), Intervale St (4 of 4), McCoba St (3 of 3), Lowe Street Pl (2 of 3), Brookline St (2 of 3), Agry Ter (3 of 3), Prospect Pl (3 of 3), Clinton Rd (3 of 3), Leonard Rd (1 of 3), Cottage St (3 of 3), Bridge St (3 of 3), Hansen Ter (3 of 3), Sachem St (3 of 3), Aucella Ct (2 of 3), Woods Ave (3 of 3), Foam Ave (2 of 3), Richard St (3 of 3), Tracy Alan Way (3 of 3), Waverly Ave (3 of 3), Homer St (2 of 3), Cooper Ter (2 of 2), Undine Ave (2 of 2), Bateman Rd (2 of 2), Whitmore Rd (2 of 2), Summit Ave (2 of 2), Lechmere St (2 of 2), Phillips Ave (1 of 2), Campbell Ct (2 of 2), Gordon Rd (1 of 2), Hywood St (1 of 2), Ocean View Ave (2 of 2), Frye St (2 of 2), Friend St (2 of 2), Breed St (1 of 2), Thomas F Carroll Way (2 of 2), Mermaid Ave (1 of 2), Thayer Ave (2 of 2), Valley St (1 of 2), View St (2 of 2), Waitt Ct (2 of 2), Pebble Ave (1 of 2), Amasa St (2 of 2), Herman St (2 of 2), Cross St (2 of 2), Baldwin St (2 of 2), Sales St (2 of 2), Concord St (2 of 2), Overlook Ridge Ter (1 of 2), Spring St (1 of 1), Carmen Ln (1 of 1), Garofalo St (1 of 1), Lilly Ct (1 of 1), Spray Ave (1 of 1), Lee St (1 of 1), Augusta St (1 of 1), Eliot Cir (1 of 1), Coral St (1 of 1), Ferragamo Way (1 of 1), Tapley Pl (1 of 1), Putnam St (1 of 1), Smith St (1 of 1), George St (1 of 1), Mcleavey St (1 of 1), Robert St (1 of 1), Paul St (1 of 1), Agneous Ave (1 of 1), Walley Way (1 of 1), Overlook Ridge Dr (1 of 1), Parkside Pl (1 of 1), Belcher St (1 of 1). Also 403 more on 161 streets of the lists above, among them Rose St (24 of 25), Lee Burbank Hwy (32 of 42), Hutchinson St (29 of 29), Broadway (126 of 135), Cooledge St (44 of 51), Proctor Ave (179 of 185), Bay Rd (29 of 30), North Shore Rd (172 of 188), Lancaster Ave (36 of 36), Washington Ave (116 of 127), Arnold St (67 of 68), Cushman Ave (46 of 49), Park Ave (157 of 161), Fenno St (107 of 111), Suffolk Ave (80 of 82), Revere Beach Blvd (84 of 117), Larkin St (44 of 45), Revere St (105 of 112), Revere Beach Pkwy (87 of 89), Rumney Rd (73 of 74), Squire Rd (55 of 61), Vinal St (45 of 46), Orvis Rd (42 of 43), Sigourney St (41 of 42), Central Ave (32 of 38), Pomona St (32 of 35), Sumner St (31 of 32), Chamberlain Ave (22 of 24), McClure St (15 of 15), Liberty Ave (12 of 12) | `matched to photos` | Same source, December 31, 2026. The numbers of many leftover homes in the map had been made up; their photos were found through the numbers of the neighbors and checked against the roof in the aerial photo. The rows of the housing authority follow the one photo of their lot. Open: buildings without a photo, small ones behind others, and streets the city's database does not know |
| All other homes | `believable stand-in` | Built from the footprint, using the mix of house types seen on the photographed streets | `inventSpec()` in `src/game/revereHouses.ts` |

- Photos were viewed on the City of Revere assessor's public site for reference only. None are stored here, and specs hold no house numbers or owner names.
- To match another street, add its homes to `houseSpecs.json` by map position. `python3 scripts/coverage.py` lists how much of each street is matched, the lowest first.
- The assessor's site refused us (403) after five browsers had loaded about 500 photos at once, December 27, 2026. The next day it was open again. Since then one browser takes one photo after the other with a pause of six seconds (about 7 a minute), which it had no trouble with. Keep to that; if it refuses again, stop and ask the city, and do not look for a way around it.
- The ground is drawn on grid lines that match the elevation data and is kept below every road. Before this, grass showed through the pavement on 235 streets.

---

## Regions Rebuilt From Records and Photos

Homes take their style and storeys from `src/data/homeFacts.json` (public MassGIS property records, FY2026), and
their roof, bays, porches and colors from the usual mix for that style. Homes in `src/data/houseSpecs.json` and
buildings in `src/data/blockSpecs.json` are matched by hand to City of Revere assessor photos. No owners, house
numbers or photos are stored. Storeys and roof shape both came out right on 28 newly photographed homes 70% of the
time (20% before the records), on 15 homes off Broadway 42% (9% before), on 10
homes in Beachmont 58% (26% before), on 8 held-out homes in Point of Pines 42% (10% before), and on the first 38 homes 30% of the time (20% before; 13 of those had no record yet).
On 8 held-out homes on Liberty Avenue it is 43% (18% before). Across all 151 photo homes
the records alone give 51% (21% before).

| Region | Buildings with records | Matched to photos |
| :--- | :--- | :--- |
| 1. Beach, Shirley Ave, Wonderland | 1,430 | 38 homes, 11 larger buildings |
| 2. Broadway, Central Revere, Bell Circle | 6,663 in total, including 72% of West Revere's homes | 15 homes, 4 shop rows on Broadway |
| 3. Beachmont, Suffolk Downs | 7,678 in total | 10 homes; 21 fuel tanks by Lee Burbank Highway, which had been drawn as brick apartments |
| 4. Point of Pines, Oak Island | 8,431 in total | 18 homes; Amaya (8 storeys) and 548 Revere Beach Blvd (7 storeys) as mid-rises |
| 5. West and North Revere | 8,960 in total, 87% of the homes here | 32 homes; Exeter House and Carlyle House as brick apartments |

A "one-storey" two-family in the records is a raised ranch: one floor over a lived-in lower level, with the door on a half
landing or up long steps. It is the most common house in the city (about 1,400), so that rule applies everywhere. Apartment
houses of three or more storeys take their height and age (brick before 1995, modern after) from the same records; their
balconies and brick colors are typical, not checked one by one.

Not verified: the Four Points hotel on Squire Road (a seven-storey slab on a low base in photos and the record, drawn here as one
lower block), the colors of 548 Revere Beach Blvd, and the
long low building just north of it, which has no record.

## Street Details

Rebuilt one region at a time; every neighborhood is done, and the earlier evenly spaced trees and poles are gone.

| What | Source | State |
| :--- | :--- | :--- |
| Trees (`revereTrees.ts`, `src/data/revereTrees.json`) | Canopy in the 1-metre 2016 C-CAP land cover published by MassGIS: position to about a metre, crown width, evergreen or not | `mapped`; kind of tree and height are typical for the crown |
| Wooden poles, wires, transformers, street lights (`revereUtilities.ts`) | City photos of Shirley Ave, Charger St, Bellingham Ave, Endicott Ave and Stevens St show the pattern | `typical`: one side of each street every 35 m or so; exact poles are not surveyed |
| Street-name signs (`trafficAndSigns.ts`) | City photo of the Charger St sign: blue, white letters, round seal at the left | `matched to one photo`; all 583 names, seal drawn as a plain stand-in |
| Dead End signs | Streets that end on the map | `from the map`; whether each has a sign is not checked |
| Side-street hydrants | Red, as in the city photo on Ward St | `typical`: about one per block |

State parkways, Revere Beach Boulevard, Ocean Avenue and Broadway keep metal lamp posts. Trees planted or cut since 2016 are not reflected.

| Region | Trees | Done |
| :--- | :--- | :--- |
| 1. Beach, Shirley Ave, Wonderland | 1,161 | yes |
| 2. Broadway, Central Revere, Bell Circle | 10,150 | yes |
| 3. Beachmont, Suffolk Downs | 2,148 | yes |
| 4. Point of Pines, Oak Island | 1,549 | yes |
| 5. West Revere, North Revere | 12,487 | yes |

## Pavement, Curbs and Sidewalks

`src/data/revereStreets.json` holds one number per street, read from the MassDOT road inventory (MassGIS copy) and matched to the game's streets by position. `getStreetRecord` in `src/data/revereCity.ts` decodes it, and `src/game/revereGround.ts` draws it.

| What | Source | State |
| :--- | :--- | :--- |
| Surface (asphalt, old surface-treated, gravel, dirt) | Road inventory | `recorded` for 1,296 of 1,455 streets |
| Pavement condition (good, fair, deficient) | Road inventory | `recorded`; how worn each street looks inside its grade is typical |
| Curb on each side | Road inventory | `recorded` |
| Sidewalk width on each side | Road inventory, whole feet | `recorded`; sides with shops keep a sidewalk even where the record says none |
| Repairs, trenches, tar lines, cracked slabs | None | `typical` |
| Driveway places and materials | Side yards wide enough for one; city photos show mostly asphalt | `typical` |
| Concrete or asphalt sidewalks | None | `typical`: concrete with curbs, a mix without |

The inventory is reported by cities and towns and can be years out of date. Streets without a record (mostly private ways) are drawn as fair asphalt with curbs and the usual sidewalks. One-way side streets are drawn without lane lines, which is `typical`, not checked.

| Region | Done |
| :--- | :--- |
| 1. Beach, Shirley Ave, Wonderland | yes |
| 2. Broadway, Central Revere, Bell Circle | yes |
| 3. Beachmont, Suffolk Downs | yes |
| 4. Point of Pines, Oak Island | yes |
| 5. West Revere, North Revere | yes |

## Houses Beside the Street

Homes are drawn from the box around their map outline, with porches, stairs and fences in front. On corner lots and
angled streets that box, or what stands before it, reached into the pavement on 654 buildings. None do now
(`npm run verify:houses`).

- `src/data/streetRoom.json` holds the answer for every building that needed one, written by `npm run fit:houses`: 223
  homes in a trimmed box, 25 larger outlines cut back along the curb, and about 1,000 fronts with a smaller entry, side
  stairs or no fence. About 560 more only had their driveway or yard paving cut where the street crosses it. The map data
  itself is unchanged, and photo-matched homes keep their look.
- 17 short lanes were wider on the map than the gap between their houses, such as Pier View Avenue, Dashwood Street and
  Adams Court. They are drawn 5.0 to 6.0 m wide (`NARROW_LANES` in `src/data/revereCity.ts`).
- Still on their sidewalk: 60 shops, apartment houses and larger buildings whose real outline is there. The walk narrows
  beside them.

---

## Parking Lots and Commercial Ground

The wide plain gray areas around shops, apartments and work yards are now 534 real parking lots and 113 work yards. The 99 earlier lots, the made-up rectangles beside shops and the gray circles around buildings are gone.

| What | Where it comes from |
| --- | --- |
| Outline of every lot and yard | Paved areas in the 1-metre 2016 NOAA C-CAP land cover published by MassGIS, kept to parcels whose state land-use code has parking or work yards, plus lots mapped in OpenStreetMap |
| Direction of the rows | Square to the building a lot serves. Where a USGS aerial photo was checked and the stripes were clear, the photo decided (71 of 762 groups of rows) |
| How full each row is | Counted on the aerial photo where one was checked (about two thirds of rows), typical elsewhere |
| Age of the paving | Brightness on the aerial photo where one was checked, varied elsewhere |
| Planted islands | Where the state canopy map or the photo shows a tree or grass inside a lot |
| Left out | 144 small paved spots beside homes, which keep the lawns and driveways they had |
| Curbs | Where paving meets lawn on the land cover map |
| Entrance to Northgate from the Squire Rd ramps | The two ramps on the map end 11 m short of the paving. The strip between them is paved by hand to join the two (`d` in `revereLots.json`), not surveyed |
| Row by the Charger St entrance to Market Basket | The last two of 36 spaces stuck out into the only lane, so they were left out by hand |
| Lawns, paving and bare ground around lots | The same land cover map, drawn at 3 metres a point (`public/assets/ground/cover-map.png`) |

Typical rather than surveyed: stall size, paint wear, cracks and patches, accessible spaces, stop lines, light poles, wheel stops, cart returns, walks along storefronts, and where each entrance sits along the street. The land cover is from 2016, so places rebuilt since then can differ. No photo is copied into the game.

| Region | Done |
| --- | --- |
| Beach, Shirley Ave and Wonderland | yes |
| Broadway, Central Revere and Bell Circle | yes |
| Beachmont and Suffolk Downs | yes |
| Point of Pines and Oak Island | yes |
| West and North Revere | yes |

## Marsh, Creeks and Shoreline

Rumney Marsh, the Pines River, the creeks and the ponds used to be plain lawn, and the beach stopped at a straight made-up line. They now follow the real outlines. Data is in `src/data/revereWater.json`, drawn by `src/game/revereWater.ts`.

| What | Where it comes from |
| --- | --- |
| Outline of the sea, rivers, creeks and ponds | 1-metre 2016 NOAA C-CAP land cover published by MassGIS, with MassDEP wetlands filling in beyond it |
| Mudflats and salt marsh | MassDEP wetlands (tidal flat, salt marsh, shallow marsh) |
| Line of the beach wall | Where sand meets the boulevard on the land cover map |
| Bridges | Where a mapped road or railroad crosses the water |
| Docks | Narrow strips over the water on the land cover map |
| Tall reeds | Edges of the marsh and shallow marsh from the same two maps |

Typical rather than surveyed: the tide level (about mid tide), bank height and steepness, seabed, bridge railings, piers and beams, how high the Route 1A bridge rises (set to 7 m), boats at the docks, and how tall and thick the reeds are. Water levels do not move with the time of day. Land across the city line is not drawn in detail.

| Region | Done |
| --- | --- |
| Beach, Shirley Ave and Wonderland | yes |
| Broadway, Central Revere and Bell Circle | yes |
| Beachmont and Suffolk Downs | yes |
| Point of Pines and Oak Island | yes |
| West and North Revere | yes |

## Towns Around Revere

Lynn, Saugus, Malden, Everett, Chelsea, East Boston, Winthrop and Nahant used to be empty green fields. They are now a simple backdrop, meant to look right from a distance. The same simple shapes show Revere's own homes and trees once they are too far away to draw in full. Data is in `public/assets/far/`, drawn by `src/game/farTowns.ts`. The game still works if those files fail to load.

| What | Where it comes from |
| --- | --- |
| Building outlines | MassGIS building structures, reduced to rectangles; big L and U shapes are split into several |
| Building height | Number of floors on the state's property map where it is listed (state land-use code otherwise), at a typical height per floor |
| Streets, lawns, woods, marsh, beach and water on the ground | MassGIS 2016 land cover and land use, at 6 metres a point |
| Hills | USGS elevation, through the public Terrain Tiles, 80 metres apart |
| City and town lines | MassGIS |
| Boston skyline: where 37 towers stand and how tall they are | Wikipedia, "List of tallest buildings in Boston" |
| Tobin Bridge: its line over the Mystic River | MassGIS land use |

Typical rather than surveyed: windows, wall and roof colors, roof shapes, where each tree stands within the woods. Sheds and very small buildings are left out, more of them farther away. Backdrop buildings inside the drivable map are solid. The Boston towers' widths and colors, the lower blocks between them, and the Tobin Bridge's height and steelwork are typical too. Nahant, Winthrop, Lynn and Boston stay visible across the water past the usual drawing distance, in haze. There are no street lights, traffic or road markings out there.

| Side | Done |
| --- | --- |
| North: Lynn and Saugus | yes |
| West: Malden and Everett | yes |
| Southwest: Chelsea, East Boston and the Boston skyline | yes |
| East: Winthrop and Nahant | yes |

## Beachmont Square

Matched one building at a time to the street photos in the city assessor database (public record). The photos are
not copied into the game. The city site gives no dates for them.

| Place | What was wrong | Now |
| :--- | :--- | :--- |
| Shops at Winthrop Ave and Bennington St | Drawn as homes: a cape, a ranch and a triple-decker | 7-Day Store and Black Horse Barber, Beachmont Laundromat, Beachmont Liquors, Samuel Barbershop, with lettered signs |
| Store by the tracks on Winthrop Ave | 12 m brick block | One-story cream stucco with a green roof edge (matched by position, not by lot number) |
| Brick apartments on Winthrop Ave | Homes and a triple-decker | Two three-story red-brick blocks, one long two-story block with a red tile edge |
| Apartments on Bennington St | 17 m tower | Five-story red brick with stacked balconies (city record says seven, the photo shows five) |
| Beachmont station (`src/game/beachmontStation.ts`) | Tracks and platforms at street level, trains crossing Winthrop Ave on the road | On a bridge over Winthrop Ave: stone and glass-block walls, blue columns, sloped metal roofs, red wire trusses, a hall under the tracks with stairs up to both platforms |
| 26 homes on both streets | Fronts guessed from records | Colors, bays, porches, doors, roofs and fences from photos |

Signs are plain lettering in `src/data/shopSigns.json`, drawn by `src/game/shopSigns.ts`. They are not copies of any
logo. Side and back walls, and anything the photos do not show, are still typical guesses. Not found in the game: a
house near the south end of Bennington St, two rows of townhouses and a yellow triple-decker.

The station follows freely licensed photos on Wikimedia Commons (2012 to 2019, for reference only). Its clock tower is
left out because it was gone by December 2019. Room sizes, stair positions, the height of the bridge, and the concrete
walls along the ramps are typical, not measured. Farther north the tracks pass under Revere Beach Parkway, see
"Revere Beach Parkway Bridge" below.

---

## Beach Street

The blocks around the library, matched to the street photos in the city assessor database and to freely licensed photos
of the two National Register buildings on Wikimedia Commons (both for reference only). Drawn in `src/game/beachStreet.ts`.

| Place | What was wrong | Now |
| :--- | :--- | :--- |
| First Congregational Church (Beach St at School St) | Plain brick block; its name and a steeple sat on a house next door | Dark red shingles, cream band, corner tower with four clocks |
| First Baptist Church (Beach St at Library St) | Brick block; its name and a steeple sat on a house across the street | White clapboard, pointed windows, corner steeple |
| Immaculate Conception Church | Red brick church with a tall tower | Gray boards over stone, timber porch, slim spire, old bell |
| Old rectory, now the history museum | One-story house | Three stories, two rounded bays, columned porch |
| 1710 meetinghouse (265 Beach St) | Three-story house | Gray shingles, arched windows, brackets, painted brick below |
| Funeral home, 7-Eleven, Youth Center, telephone building | Generic shop, two houses and an apartment block | Drawn from photos, with signs |
| 26 homes and 4 apartment buildings on Beach St and the side streets | Fronts guessed from records | Colors, porches, bays, roofs and doors from photos |

The two church names moved with `movedFrom` in `src/data/verified-businesses.json`; `revere-city.json` is unchanged. Sides
the photos do not show are plain or typical. The convent at 109 Beach St follows a written description only. The brick
school across the street and a few homes had no photo.

---

## Revere Street, Shirley Avenue and Malden Street

Matched one building at a time to the street photos in the city assessor database (public record, viewed for reference, none
copied). The city site gives no dates for them; some shop signs may have changed since.

| Street | What was wrong | Now |
| :--- | :--- | :--- |
| Revere Street, Broadway to the beach: 80 homes, 26 shops and apartment buildings | Fronts guessed from records. Several one-story shops were tall apartment blocks or homes; many corner houses faced the side street | Colors, roofs, bays, porches, doors and fences from photos: the two houses with round towers near Broadway, the brick block of the recording studio, the funeral home, the corner store with the long red awning, the dance studio with its columned porch, the restaurants, the townhouse row by the beach |
| Shirley Avenue, what was still a guess: 4 homes, 14 shops and apartment buildings | Two of the new apartment blocks were drawn as one- to three-story shops, a laundromat as a home | New apartment blocks with their real number of floors, the shop rows with their awnings and signs, the three-decker with the stacked porches |
| Malden Street, Broadway to just past Patriot Parkway: 28 homes, 1 shop | Fronts guessed from records | Brick ranches, capes with their dormers, the yellow-brick two-family with two bays, the barber shop on the corner |

- **One outline, several buildings.** The map draws some neighbors as a single shape. Shops and flat-roofed apartments are now split
  across the front (`parts` in `blockSpecs.json`). Houses with pointed roofs cannot be split yet, so only one of the pair stands there:
  the gray twins east of the brick hall near Roosevelt Street, the tall cream house and the bungalow beside it near Sagamore Street, and the
  porch house beside the three-decker on Shirley Avenue.
- **Not matched on Revere Street:** a gable-roofed pair near Breed Street under one outline; the store row at Shurtleff Street, the medical
  building at Friend Street, the small house on a three-cornered lot east of Pierce Street and the new apartments at Sachem Street, whose
  outlines the drawing code for homes and shops does not take; the brick apartments at Hawes Street, which already had an entry with three
  floors (the photo shows four, dark brown, with balconies).
- **Not sure:** the gray apartment block on the corner of Shirley Avenue and North Shore Road is only seen at the edge of a neighbor's photo.
  The arches and round window of the brick hall near Ford Street are left out; it is a plain brick block of about the right height.
- **Not matched on Malden Street:** one split-level home, and everything west of about Patriot Parkway.
- Sides and backs are typical, not from photos. The signs are plain lettering in `src/data/shopSigns.json`, no copied logos.

---

## Around the Garfield School

Matched to the street photos in the city assessor database (for reference only).

| Place | What was wrong | Now |
| :--- | :--- | :--- |
| Garfield School (`src/game/garfieldSchool.ts`) | One brown brick block with a made-up sign facing the tracks | Tall brick gym with red doors and white steel screens on the roof; light three-story wings with red bands; columned entrance toward Garfield Ave |
| 64 homes on Garfield Ave, North Shore Rd, Dix, Blake, Avalon and Cove Sts, and Wolcott Rd | Fronts guessed from records; two real homes drawn as sheds | Colors, porches, bays, roofs, stairs and doors from photos |
| Apartments south of the ball field | Generic block | Two-story brick with white panels |

No photo shows the side of the school by the tracks, so it repeats the classroom windows. A few homes in these blocks had no
usable photo.

The basketball court beside the school is real: aerial photos show it exactly where the game has it. What was missing is the
baseball field next to it (`src/data/ballFields.ts`). The game drew the edge of its infield as a chain-link fence on patchy
ground. It now has a full-size diamond at its real place, size and angle, with the outfield running up to the school (USGS aerial
photos, public domain). The backstop, benches and mowing stripes are typical.

---

## Revere Beach Parkway Bridge

Bridge R-05-016 carries the parkway over the Blue Line and State Road. The game had all three crossing at street level.

| What | Source |
| :--- | :--- |
| The bank the road climbs, the height of the deck (8.2 to 8.6 m, tracks and State Road at about 2.7 m) and the walls on both sides of the tracks | USGS 1 m lidar height map, public domain (`src/data/parkwayBridge.json`) |
| Place, skew and width of the deck, State Road under the east half | USGS aerial photos, public domain |
| Two spans of steel beams under a concrete deck, on the old walls | The bridge engineer's project page |
| Stand-in | Railings and fence, the pier, stone and concrete, paint, thickness of the deck. No usable street photo was found |

- One spot on the map can now have two heights there. Cars, people, traffic, cameras and the GPS line keep to the level they are on
  (`getHeightNear` in `src/data/elevation.ts`); streets are drawn at theirs (`measureFor`).
- The overhead wire and the arms on the train roofs come down to pass under the beams. Power lines along State Road stop at the bridge.
- The bridges at Broadway, Shirley Avenue, Beach Street and Revere Street have sections of their own.

---

## Blue Line Cut and Revere Beach Station

Beach Street and Shirley Avenue cross over the Blue Line, which runs in a cut 5.5 m below them with the station in between. The
game had the tracks at street level, a made-up station in a parking lot, and no health center.

| What | Source |
| :--- | :--- |
| Height of the streets, the banks and the track bed (1.8 m at the rails, 7.2 to 7.4 m on the bridges), and the real ground of the blocks around them, which was up to 3 m too low | USGS 1 m lidar height map, public domain (`src/data/blueLineCut.json`) |
| Place and size of both bridges, the walls, platforms, canopies, lobby, the path along the top of the wall and the health center | USGS lidar and aerial photos, public domain |
| Steel lobby over the tracks, quarter-round window, green columns, orange ribs, wood ceiling, tile band, name strips, old stone at the Shirley Avenue end, stairs from the outbound platform to both streets | Photos on a transit fan site, seen for reference only; none copied (`src/game/revereBeachStation.ts`) |
| Health center: rounded ends, roof stepping up to the middle | USGS aerial photos; white panels and blue-green window bands from photos seen for reference only (`src/game/healthCenter.ts`) |
| Stand-in | Inside of the lobby, stairs and elevators in it, doors, railings, lamps, benches, beams under the bridges, floor heights and entrance of the health center |

- The map's outline of the health center runs on over the tracks along the lobby, so the game used to leave the building out. It is
  drawn from its own plan now. No sign: none could be read.
- People can walk from the path through the lobby down to both platforms, and up from the outbound platform to both streets. The real
  stairs at the ends are exits only.
- Crossings are now a list (`CROSSINGS` in `src/data/crossings.ts`), each with its ground, walls and decks; `src/game/crossings.ts`
  draws them all.
- The ground eases into the city's coarser ground at its edges. Toward the beach that ground has its real height as well, see
  "The Ridge under Revere Beach Boulevard" below.

---

## The Ridge under Revere Beach Boulevard

The boulevard and the beach lie on a long ridge that the game's coarse height map had missed. All of the road was too low, by 1.9 m on
average and up to 3.9 m. It now keeps within 0.15 m of the real height from Eliot Circle to Carey Circle.

| What | Source |
| :--- | :--- |
| Height of the boulevard (3.5 to 5.2 m), the lower ground behind it, Ocean Avenue, the hill Revere Street climbs before the beach (8 m), and the landing of the Wonderland footbridge | USGS 1 m lidar height map, public domain (`src/data/realGround.json`) |
| Winthrop Parkway along the water in Beachmont, 1.1 m too high to 2.2 m too low before, with waves in it. Now mostly within 0.4 m | The same height map |
| Where the wall and the water's edge are | As before, see "Marsh, Creeks and Shoreline" |
| Typical | Slope of the sand. The water's edge was mapped near high tide and stays where it was, so the beach is narrower and steeper than the real one at half tide |

- `realGround.json` holds heights for the ground's own grid (16.7 by 17.5 m), chosen to come closest to the real ground, with the streets
  counting most. Steps smaller than that, such as retaining walls behind the buildings, come out as slopes.
- Heights between the points of the grid now lie on the same flat triangles the ground is drawn with (`getRawTerrainHeight`). Before,
  they followed a curved surface that could be more than 0.3 m off on steep ground, and grass or asphalt showed through paving.
- Streets are drawn in smaller pieces where the ground bends under them, and the round patches at their joints follow the ground a
  little below them. They used to cover the yellow lines on slopes.
- A building pit at the south end and narrow ditches were left out of the height map.

---

## Real Ground Heights, Region by Region

The city's ground came from a coarse height map (80 m apart) that missed hills, banks and hollows. Region by region it is replaced
with the USGS 1 m lidar height map (public domain), fitted to the ground's own grid with the streets counting most
(`src/data/realGround.json`).

| Region | Done | Streets off by, on average (before, now) |
| :--- | :--- | :--- |
| 1. Beach, Shirley Ave, Wonderland | yes | 0.63 m, 0.05 m |
| 2. Broadway, Central Revere, Bell Circle | yes | 1.31 m, 0.07 m |
| 3. Beachmont, Suffolk Downs | yes | 1.77 m, 0.09 m |
| 4. Point of Pines, Oak Island | yes | 0.68 m, 0.06 m |
| 5. West and North Revere | yes | 1.11 m, 0.07 m |

- The finer ground at bridges and cuts was made again on top of it, so it meets the real ground at its edges.
- Ponds, and streams above the tide, moved with their banks; tidal water kept its level. Under rivers the ground carries on from the
  banks.
- Left out: narrow ditches and dikes, and the bumps the height map makes up under large buildings. Yard terraces and retaining walls
  come out as slopes, because the grid is 17 m wide.
- Houses on slopes are dug into the hillside at the back, up to about the windowsills, instead of standing on top of their highest
  corner. Where more than 2.35 m shows below the front door, that is a lower level with a garage or windows (typical, not surveyed).
  Front stairs and driveways follow the yard. Run `npm run fit:houses` after changing heights.
- Where a side street stands on a cliff right above a main road, the main road keeps its real height and the side street comes out lower
  than it is (the end of John Mooney Road, by about 6 m).
- Kept as it was: the new streets and buildings at Suffolk Downs, which are younger than the height map (it still shows the racetrack
  and piles of dirt), and a band under the raised Revere Beach Parkway by the Blue Line, whose bank has finer real ground of its own.
- The General Edwards Bridge starts from its real banks, which climb to about 5.7 m, and only the bridge itself rises from there (to
  about 10.7 m; that height is a stand-in, because the height map leaves bridges out).
- Filled in: about 135 small false pits in the pieced-together map, and loose bumps with no street on them.
- Samuel R. Cutler Highway's bridge over the old rail bed by Jordan Street has a section of its own below.
- The two Salem Turnpike bridges are almost level now, because their banks turned out to be as high as the road on them.
- Measured without bridge decks and the ends of streets past the map's edge.

---

## Route 1 over the Northern Strand Trail and Linden Creek

North of Copeland Circle, Samuel R. Cutler Highway (Route 1) crosses the bed of the old Saugus Branch Railroad, now a paved path for
walking and cycling, and a creek beside it. The game had a solid bank there, and a piece of the path was a parking lot.

| What | Source |
| :--- | :--- |
| `trailBridge.json`: the banks, the slopes under both ends, the rail bed and the creek's bed | USGS 1 m lidar height map, public domain |
| Four spans, 42.3 m in all, a deck 24.3 m wide with a walk on each side, steel beams | National Bridge Inventory, R050023AGDOTNBI: built 1937, rebuilt 1977 |
| The path from the Malden line to Salem Street, 1.2 km (`src/data/strandTrail.ts`) | Its line read off USGS aerial photos; it lies in the middle of the rail bed on the height map |
| Linden Creek's line and level by the bridge | The same height map |

- The three rows of columns stand where they divide the length evenly. The path then goes through the second span and the creek through
  the third, as on the height map.
- Typical, not measured: six columns to a row, the walls between their feet, the depth of the beams, the path's width (3 m) and its
  gravel edges. No photo of the bridge itself could be found.
- The inventory gives a slant of 30 degrees, but on the height map the banks lie almost straight across, so the bridge does too.
- The path is not on the GPS, and nobody walks or rides on it by themselves.

---

## Revere Street over the Commuter Rail

The tracks under Revere Street are the Newburyport/Rockport line, not the Blue Line. The game had them at street level.

| What | Source |
| :--- | :--- |
| Track bed (3.3 m) in an earth cut, the street about 5.7 m above it, and the real ground of the blocks around it, which was up to 3 m too low | USGS 1 m lidar height map, public domain (`src/data/revereStreetBridge.json`) |
| Place and width of the bridge | USGS aerial photos, public domain, and the street's mapped width |
| Stand-in | The bridge itself: the height map leaves it out and no usable street photo was found. Walls, beams, railing and fence are typical ones |

- No trains run on this line in the game.

---

## Revere Beach Parkway over Broadway

Bridge R-05-015. The game had the parkway and Broadway crossing at street level without a junction between them.

| What | Source |
| :--- | :--- |
| The long bank the parkway climbs on both sides, up to 9.6 m, with Broadway at about 4.3 m under it | USGS 1 m lidar height map, public domain (`src/data/broadwayBridge.json`) |
| Place, skew and width of the bridge | USGS lidar and aerial photos, public domain, and the mapped widths of the roadways |
| Stand-in | Beams, stone walls, railing and thickness of the deck. No usable street photo was found |

- The corner by the creek southwest of the bridge is left out of the finer ground (`notch`), so the shoreline stays as it was.
- At the east end the bank eases down to the game's older, lower ground sooner than the real one does.
- Sidewalks now run over and under all of the bridges.

---

## Bridges over the Commuter Rail by Bell Circle

The game's ground came from a coarse height map here: the tracks climbed over hills up to 5 m high, and the streets crossed them at
street level. The strip along the tracks now has its real shape, in parts that join on to each other (`makeStrip` in
`src/data/crossings.ts`).

| Part | What | Source |
| :--- | :--- | :--- |
| `parkwayRail.json` | Revere Beach Parkway, 10.6 m up, with the tracks at 4 m, the banks of the ramps to Bell Circle, and Winthrop Avenue's end | USGS 1 m lidar height map, public domain |
| `burbankRail.json` | Lee Burbank Highway, climbing from 11.5 m to 14.5 m, over the tracks at 4.9 m and the ramp to Bell Circle beside them; the forked banks of the ramps | The same height map |
| `vfwRail.json` | VFW Parkway, 11.9 m up, with the tracks at 5.1 m in a cut that runs on to the north; Bell Circle, and the end of Shirley Avenue | The same height map |
| `burbankParkway.json` | Lee Burbank Highway over Revere Beach Parkway, coming down from 15 m on the hill to 11 m, with the parkway at 6 m under it, and the ramp that loops under it | The same height map |
| | Place, skew, length and width of the bridges | The same map and USGS aerial photos, and the mapped widths of the roadways |
| | Stand-ins | Beams, piers, stone walls, railings and wire fence. No street photo was used |

- Around the edges the ground eases over about 30 m to the coarse height map that the rest of the city uses.

## Bridges of Route 1

The Northeast Expressway crossed the city's streets at street level in the game. These parts give the highway its bank and its
bridges, with the same `makeStrip` as the bridges by Bell Circle. North Shore Road at Gibson Park is built the same way.

Every spot where two streets cross on the map without a junction was checked against the height map. No street bridge over another
street is left at street level.

| Part | What | Source |
| :--- | :--- | :--- |
| `maldenBridge.json` | Route 1, 11.3 m up, over Malden Street at 6.1 m | USGS 1 m lidar height map, public domain |
| `sargentBridge.json` | Route 1, climbing from 12.3 m to 13 m, over Sargent Street at 7.1 m, with the bank of the ramp beside it | The same height map |
| `hySilBridge.json` | Route 1, coming down the hill from 14.4 m to 13 m, over Hy-Sil Avenue at 7.2 m | The same height map |
| `mountainBridge.json` | Mountain Avenue, climbing from 26 m to 29 m, over Route 1 at 20.5 m in its cut | The same height map |
| `parkBridge.json` | Park Avenue, climbing from 30 m to 33 m, over Route 1 at 24.3 m, and the cut between the two streets | The same height map |
| `route16Bridge.json` | Route 1, 10.2 to 10.5 m up, over Revere Beach Parkway at 4 m, and the two ramps that loop up to it around their hollows | The same height map |
| `salemBridge.json` | Route 1, 8.2 to 8.6 m up, over Salem Street at 2.8 m, with the banks of its ramps | The same height map |
| `copelandSouth.json`, `copelandNorth.json` | Route 1, 9 to 10.7 m up, twice over Copeland Circle at 3.7 to 4.5 m; the long bridge in the north also spans the hollow and the bank of a ramp that no street uses | The same height map |
| `gibsonBridge.json` | North Shore Road, 8.8 to 9.6 m up, over Gibson Park Drive at 2.7 m, and the ramp that loops up to it | The same height map |
| | Place, skew, length and width of the bridges | The same map, and the mapped widths of the roadways |
| | Stand-ins | Beams, piers, concrete walls, railings, and the wire fences on Mountain Avenue and Park Avenue. No street photo was used |

---

## City Audit, December 2026

The whole city seen from above in the game, next to public-domain USGS aerial photos, area by area, and checked against city
and local news for what has changed since those photos. Everything here is inside Revere.

| Place | Was | Now | Source |
| --- | --- | --- | --- |
| Wonderland dog track | Grandstand and a pond | Building site of the new high school: steel frame, bare ground, fence (`src/data/highSchool.ts`, `src/game/highSchoolSite.ts`) | City's site plan (July 2025), project reports of November and December 2026 |
| Trailer park off Pratt Court | 100 small houses | Fenced empty lot (`src/data/goneBuildings.ts`) | News of 2024 and 2025 |
| 420 Revere Beach Boulevard | Parking lot | Jack Satter House, nine floors (`src/game/beachApartments.ts`) | Aerial photo, owner's web page |
| 360 Revere Beach Boulevard | Parking lot | The Atlantica, four floors | Aerial photo, listing page |
| 13 ball fields | 11 of one kind, most facing the wrong way, each inside a tall closed fence | Place, direction, size and infield of each (`src/data/ballFields.ts`); new: high school baseball and turf field, second diamond at the Whelan School | Aerial photos, outlines on OpenStreetMap |
| McMackin Field, Winthrop Avenue | Old field in a hollow | Raised, with turf, press box, nets, bleachers and scoreboard | News of 2025 and 2026 |
| Marsh by Oak Island | Pond of four acres | Marsh with its creek | Aerial photo, USGS height map |
| Rumney Marsh and the knoll by Salem Street | Bare grass | 1,435 more trees | Aerial photos |
| Roughan's Point | Sand bar that ended in open water | The breakwater | Aerial photo |
| Garbage truck lot by Railroad Street, off Revere Beach Parkway | Empty, later four rows of school buses by mistake | About 80 trucks where they stand, red cabs with yellow or white bodies, some with containers, and the containers north of the building (`src/game/truckYard.ts`) | State aerial photo of spring 2023 (MassGIS, 15 cm, no restrictions), which shows the lot full; spring 2025 the same with most of them out. What kind of truck each is, by its roof. The slogan and the numbers on them are made up, and so is where the few that are out drive |
| Side streets, trash day | Nothing at the curb | Blue carts and brown recycling bins in front of 104 houses, and 11 garbage trucks that stop for them (`src/data/trashPickups.json`) | City of Revere, trash rules and "The Barrels Are Coming": every house of up to six apartments has a blue 65-gallon cart with the city's seal, and a brown bin for recycling. Which houses have theirs out, the streets and the times of the trucks are made up, and it is trash day every day |
| Shops all over | Roofs in the color of the sign | White or gray roofing | Aerial photos |
| Oil terminal | White tanks only | One is blue | Aerial photo |
| Belle Isle Inlet | No docks | Three docks: below the building at the foot of the hill by Winthrop Avenue, and two farther east. Walkways slope down from the bank to the floats | Aerial photos |
| Eliot Circle | Four wooden poles with wires strung across the circle | None; it keeps metal lamps like the state roads around it | Aerial photos show no wires, but are too coarse to rule them out |
| Eliot Circle, shape | Narrow ring road around an island 34 m wide, gravel and grass around it | Island 25 m wide, about 17 m of pavement without lines, 15 angled spaces and two accessible ones on the beach side, crosswalks on all four streets, walks, lawns, trees (`src/data/eliotCircle.ts`, `src/game/eliotCircle.ts`) | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions) |
| Promenade at the south end | Beach wall 20 m out on the sand | Walk along the sand from the boulevard to Ocean Pier Avenue with a low wall around the bend, level ground up to it | Same photo; USGS height map |
| Revere Beach Boulevard, width | 8.3 m wide south of Revere Street, 11.2 m by Shirley Avenue, 10.6 to 15.6 m farther north | 12.2 m from curb to curb all along: two lanes of 3.5 m and a parking lane of 2.6 m on both sides, also where it is one way (`src/data/beachBoulevard.ts`, `.json`) | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions), read at 26 places: 11.4 to 13.0 m, 12.2 m on average |
| Revere Beach Boulevard, crosswalks | At street corners only | 37 crosswalks where the photo has them; at 16 of them the curb stands out into the parking lanes. Hatched strips without parking by the clock | Same photo |
| Promenade, whole beach | 3.8 m wide, beach wall 6 to 12 m from the middle of the street | As wide as the way to its wall, mostly 5 to 7.5 m; the wall stands where its shadow shows, with gaps at the pavilions, and ends 600 m before Carey Circle, where the walk meets the sand | Same photo, wall read every 10 m |
| Broadway, creek to Brown Circle, width | 12.4 m, 12.8 and 14.8 m at some corners | 13.7 m from curb to curb: two lanes of 3.5 m and 3.35 m beside them on both sides (`src/data/broadway.ts`, `.json`). The turn lanes at four corners stay | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions), read at 24 places: 12.1 to 15.9 m, 13.8 m on average |
| Broadway, bus lane | None | Bus and bike lane along the west side, red in 22 stretches, with its white line. Cars park in it as they may after 9 in the morning, but not at the bus stops | Same photo for where it is; Revere Journal, MBTA and Streetsblog for what it is and its hours, weekdays 4 to 9. Between Taft Street and Pleasant Street the photo shows darker asphalt and no lane |
| Broadway, crosswalks and parking | At street corners by rule; parking bays along both curbs | 24 crosswalks where the photo has them, two boxes to keep clear, no parked cars where the photo shows none | Same photo |
| Revere Street, Broadway to the beach, width | 7.4 m without any lines for the 800 m in the middle, 10.6 to 11.4 m elsewhere | 10.6 m from curb to curb: 2.2 m on the south side for parking, the double line in the middle of the rest, and a white line 1.3 m from the north curb (`src/data/measuredStreets.ts`, `.json`; `w` and `pk` in `revere-city.json`). 7.2 m for the one-way end at the beach | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions), read at 26 places: 9.9 to 11.5 m, 10.4 m on average |
| Beach Street, width | 8.8 m from Broadway to Pleasant Street, 10.6 m to Mahoney Circle, 10.4 to 11.4 m east of the parkway | 9.8, 10.2 and 10.2 m. Cars park on the south side west of the circle and on the north side east of the parkway, and the double line is off the middle of the street to match | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions), read at 42 places: 9.5 to 10.6 m, 10.1 m on average |
| Shirley Avenue, width and lanes | Two lanes one way, 9.8 to 10.6 m, no parked cars | 9.5 m: one lane one way between two parking lanes of 2.1 m with marked bays, no other lines. The traffic plan uses the one lane | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions), read at 14 places: 9.2 to 10.4 m, 9.7 m on average |
| The same three streets, crosswalks | Bars at both sides of nearly every corner | 46 where the photo has them, 9 of them only two lines, some at a slant; those over the side streets are two lines, or bars at the bigger corners and all along Shirley Avenue; a box to keep clear at Bay Road. The one west of North Shore Road on Revere Street is a guess: the corner had just been repaved | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions) |
| The same three streets, no parking | - | By crosswalks and corners, at bus stops, on the bridge, in turn lanes, and in front of the school with the bus lot on Revere Street. How full the curbs are is typical, not counted | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions) |
| Not done there | - | The curbs that stand out at a few corners of Shirley Avenue, and the bike symbols on Revere Street | - |
| Ocean Avenue, width and lanes | 11.4 m up to Chester Avenue and 14.2 m with four lanes south of it, no parked cars | 18.2 m from Revere Street to West Street, one wide lane each way and 2.4 m on each side for parking; 12.4 m from there to Eliot Circle, 7.4 m of it to drive on. Only the middle is marked, with the dashed lines and the turn lane by Beach Street and the striped strip at the north end | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions), read at about 20 places: 17.5 to 18.5 m |
| Winthrop Avenue, width and lanes | 9.3 to 11.4 m in the west; 11.4 to 12.4 m by Beachmont station; two lanes one way, 8.2 to 8.8 m, beyond it. No parked cars | West of the parkway 9.4 m with cars on the southwest side up to Beach Street and on the northeast side after it; 9.8 m without parking by the station; beyond it 9.4 m, one lane one way with cars on both sides | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions), read at 19 places. The last piece to the city line was right (7.1 m). The first 100 m east of the parkway, where the street is split, were left as they were |
| North Shore Road, width and lanes | 10.7 to 14.2 m between Eliot Road and Wonderland, four lanes in the north, no parked cars | 10.2 m with cars on the east side up to Kimball Avenue; 18 m, one lane each way and cars on both sides north of it | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions), read at 21 places. The two roadways of the highway north of Wonderland (7.8 to 14.6 m) were looked at in 48 places, were within about a meter wherever the edge can be made out, and kept their width |
| The same three streets, crosswalks | Bars at both sides of most corners | 60 where the photo has them, those across the highway, at Harris Street and at Blake Street only two lines; two in halves on either side of the island by Shirley Avenue. Side streets have bars, two lines or nothing, by corner. A faint slanting one across the highway at Mills Avenue is left out, because most of it is worn away | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions) |
| The same three streets, parked cars | - | As full as on the photo: Ocean Avenue 70%, Winthrop Avenue 55%, North Shore Road 50%; none on the east side of Ocean Avenue north of Chester Avenue, in turn lanes or by crosswalks. Cars that stand across the curb by the lots on North Shore Road stand along it here | One day in spring 2025 |
| Not done there | - | The curbs that stand out around the parking bays of Ocean Avenue south of West Street, its yellow stripes by Revere Street, and the arrows of the turn lanes where they differ | - |
| Squire Road, width and position | 8.3 m for each roadway between Brown Circle and Charger Street, 8.3 m from there to Sigourney Street | 11 to 11.2 m each between Brown Circle and Charger Street; toward Copeland Circle 12.6 m with three lanes up to Sigourney Street, then 9.6 m; toward Brown Circle 10.2 m, an average, because it is 8 m by the old rail bridge and up to 13 m with a turn lane. Both roadways moved outward by up to 1.6 m, with the ends of the side streets, so that the median is as wide as it is | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions), read at 50 places. West of Copeland Circle the widths were right within about a meter and a half, except for 180 m that were too narrow |
| Bennington Street, width and lanes | 13 m, four lanes, no parked cars | 18.4 m from the city line to Crescent Avenue: four lanes of 3.3 m and 2.6 m on each side for parking, about 60% full | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions), read at 16 places. South of the line it is Boston's and was left as it was, so the street gets narrower there |
| American Legion Highway, width and lanes | 8.3 m for each roadway | The southbound one has a third lane for turning left over the last 150 m before Revere Street: 11.4 m, moved 2 m toward the median. The rest was right within about a meter | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions), read at 48 places |
| The same three streets, crosswalks | Bars at the corners of Squire Road, none on American Legion Highway | 16: across both roadways of Squire Road at Charger Street, Sigourney Street and two driveways west of Copeland Circle, on both sides of Revere Street and in the middle of Bell Circle on American Legion Highway, all only two lines; two with bars at Everard Street on Bennington Street | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions) |
| Not done there | - | The signals and turn lanes at the two driveways west of Copeland Circle, the turn lane before Sigourney Street, the slip lanes' own crosswalks, and the part of Bennington Street where it splits before Beachmont Square | - |
| Revere Beach Parkway, VFW Parkway and Lee Burbank Highway, width | 8.3 m where they have two lanes, without a shoulder | Two lanes and a paved right shoulder behind a solid white line: westbound parkway west of Vinal Street 10.4 to 11 m, VFW Parkway 11.2 to 11.6 m, Lee Burbank Highway 11.4 m and 9.4 m on its bridges. The rest of the parkway (three and four lanes) was within about a meter of the photo and stays | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions) |
| The same three, sidewalk | 1.95 m beside the westbound parkway at the Broadway bridge | None there, as on the photo | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions) |
| The same three, crosswalks | Bars across every corner of the parkway | 10 across the roadways: bars at Winthrop Avenue and at North Shore Road, only two lines west of the Winthrop Avenue junction, at the VFW Parkway's start and at its driveway to the mall; none on Lee Burbank Highway. Bars on eight side streets, seven corners and the middle of the North Shore Road junction without any | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions) |
| Not done there | - | Arrows and the right-turn lane before the mall, the ramps and frontage pieces, and the crosswalk that may lie under cars on the westbound side south of North Shore Road | - |
| Route 1 (Northeast Expressway), width | 12.4 m each way, three lanes from curb to curb | 15.9 m each way: a 1.35 m shoulder on the left, three lanes of 3.65 m, a 3.6 m shoulder on the right; four lanes at the ramps by Sargent Street, Malden Street and Revere Beach Parkway. The same width is carried on to the end of the road just past the city line, so that it does not narrow at the line | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions) |
| Route 1 (Cutler Highway), width | 12.4 m with three lanes, 8.9 m with two | Three lanes and both shoulders in 14.7 m by Malden Street; two lanes and a right shoulder in 10.4 to 12.6 m through Copeland Circle, striped where the photo shows it; 8.8 m without a shoulder southbound from Salem Street to the trail | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions) |
| Route 1, middle | Bare ground between the two directions | Concrete wall 1.05 m high from the city line to north of Copeland Circle, as on the photo. Its height and shape are the usual ones, not measured | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions) |
| Route 1, bridges | Deck edges 2.8 m outside the curbs | Edges where the photo shows them: 0.3 to 1 m outside the curbs at Sargent Street, Hy-Sil, the parkway and Copeland Circle, 1.6 to 2.6 m at Salem Street and the trail | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions) |
| Copeland Circle, width | 6.8 and 8.3 m | 12.2 m: two lanes of 4 m, or one, between shoulders of 2 to 4 m, with yellow and white stripes on the shoulders beside the single lane | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions) |
| Not done there | - | Arrows, painted V shapes where ramps part, sign bridges, the third lanes where ramps join the circle, and the ramps themselves | - |
| Mountain Avenue, width, parking and lines | 9.4 to 10.6 m with a yellow line, no parking lane | 9.2 m from Route 1 to Broadway, cars along the north curb only, no lines at all; 9.5 m east of Broadway with a double yellow line and cars along the south curb. Cut in two pieces at Broadway for that. Toward Washington Avenue the width stays, without parking | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions) |
| Washington Avenue, width, parking and lines | 7.1 m at the south end, 10.6 m elsewhere, lane lines | 9.8 m at the south end with cars along one curb, 10.3 to 10.4 m elsewhere without parking, only a double yellow line in the middle. The part outside Revere is untouched | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions) |
| Malden Street, width, parking and lines | 10.6 m, and 8.8 m where it is one way | 10.5 to 10.8 m, cars along one curb on two stretches, only a double yellow line in the middle; 11.2 m where it is one way, cars along both curbs | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions) |
| The same three streets, crosswalks | Bars wherever a side street meets them | With bars where the photo has them (11 on Malden Street, 2 on Washington Avenue, 2 on Mountain Avenue at Broadway), two lines across the side streets, none at nine corners where the photo shows none | State aerial photo of spring 2025 (MassGIS, 15 cm, no restrictions) |
| Not done there | - | The driveway crosswalk by the school at the east end of Malden Street and the island beside it, and how many cars park at any hour, which is a guess from one photo | - |
| Wires, whole city | 65 runs went through a building or over its roof line | None do. At a bend one more pole takes them around the corner, across the street if need be (`roofCheck` in `src/game/revereUtilities.ts`) | Rule, not a survey |

Looked at and left alone: the warehouse on Lee Burbank Highway (it replaced the tank farm that is in the photos), the warehouse
at the old cinema on Squire Road, and 19 streets that stop just short of another one (real dead ends).

Made up or typical: which boats lie at the docks; the words on the bus lane of Broadway (too small to read); which spaces along the boulevard and Broadway are taken, the look of the promenade's benches and how many there are; what grows in the beds at Eliot Circle, the look of its benches, signs (blank: they cannot be read), stone and lights, and the height of its wall; where beams, cranes, trailers and heaps stand at Wonderland; backstops and benches; the spot of the press
box, scoreboard and dugouts at McMackin Field; the backs of the two apartment buildings; single stones and trees.

## Harry Della Russo Stadium's Block

`stadiumGround.json` gives the block its real ground (USGS 1 m lidar height map, public domain): the field at 4.2 m in its hollow, the
tennis and basketball courts and the jump lanes above it at 5.7 m, Park Avenue climbing from 4.7 m to 6.5 m and Allston Street falling
from 7.6 m to 5.7 m past it. It is laid out with `makeStrip`, without bridges. `stadiumField.ts` holds the track and the field,
`stadiumStands.ts` the stands, the fence along Park Avenue and the two flat-roofed buildings.

| What | Source |
| :--- | :--- |
| Track: 176 m by 76 m, six lanes, with the sprint chute in the northwest. Its inside lane measures 399.6 m | USGS aerial photo (NAIP Plus), public domain |
| Field: goal lines, yard lines, numbers, hash marks, team areas, the lines of the soccer field; goalposts 7.1 m wide | The same photo |
| Red apron inside the east curve with a landing mat, two jump lanes with sand along Allston Street, two benches | The same photo |
| Four floodlights and the scoreboard outside the northwest curve | Their spots, from the poles and shadows in the same photo. The scoreboard is seen edge-on, so what it is and its size are a judgment |
| Retaining walls along Allston Street, along Park Avenue, around the northwest curve and below the courts; slopes at the gates | The sharp edges in the height map |
| Stands: thirteen rows of metal benches, 77 m long, stairs, ramps at both ends, open below | Plan from the aerial photo and the city's outline; heights measured on a photo of the entrance from April 2022 (Chris Rycroft on Flickr, CC BY 2.0). The rows and the length agree with the 2,250 seats that Boston City FC gave in 2019 |
| Press box with its sign, two air conditioners, chain-link roof rail, loudspeaker; landings beside it; steel frame; brick room with a blue door; tan screen behind the eastern half | Measured on the same entrance photo |
| Brick piers, black fence, three gates | Piers and gates from the aerial photo, their look from the entrance photo |
| Two shipping containers below the western half | White roofs in the aerial photo, their tops in the entrance photo |
| Field house at the corner of Allston Street (was a four-storey apartment block) and the small building east of the stands (was a house) | Outlines from the city; one storey, dark flat roofs, light walls from the aerial photo |

- Stand-ins: a plain letter for the emblem at midfield, on the press box and at the gate; concrete walls with pipe railings; the height of the mat and of the lights.
- Not shown: lettering on the home straight that the photo is too coarse to read, and stored hurdles.
- Taken out: bleachers on the north side and a fence around the field, which the photo does not show.
- No photo from the ground was found of the two flat-roofed buildings or of the stands from the field. Their doors and windows, the
  windows of the press box, the ramps' railings and what the small building is for are typical ones.
- The stands can be climbed by the ramps, and people can walk below them from the gate on Park Avenue.
- The field house stands at the height of the field, as the survey shows, so only its upper half rises above the sidewalks.
- Level pads at other courts and fields fade out all the way round; turned ones used to be cut off at their corners.

---

## Ball Courts

All 12 basketball and 8 tennis courts, gone over one by one in December 2026 with the aerial photo, the height map, pictures of
each and a few seconds of a game on each (`[courts]` in a commit message, `scripts/court-tour.py`). `npm run verify:courts` keeps
what can be measured.

| What was wrong | Now |
| :--- | :--- |
| Grass came up through the corners of eight courts, by up to 0.4 m at Hill Park and Harmon Park, and people next to courts stood in the ground or over it, because the ground is drawn between points 17 m apart | The ground around courts is drawn in pieces of 2 m (`src/game/courtGround.ts`), and slopes from each court to the next one or to the land nearby. The banks at Hill Park are dug out to the courts, which lie 1 m further south, in the middle of the level ground in the height map |
| The light of the South tennis court at Hill Park lay over the edge of the wall to the field, the one of the North court on a bank | Both are next to their court, on level ground |
| Tennis courts stood on concrete 0.3 m high, up to 0.5 m at Curtis Park, with a gap between two of a pair | As high as the basketball courts, and pairs meet |
| Benches and lights of the two Hill Park basketball courts stood on each other's paving, benches at Louis Pasteur Park in the street | On the open sides |
| Curbs of the parking lots ran across the courts at Gibson Park and Central Revere Park | They stop at the court |
| Hoops, fences behind the baselines, benches, light poles and tennis nets could be walked and driven through | They are solid (`courtSolids()` in `src/data/courts.ts`) |
| Feet sank into the paving at the ends of courts | People stand on all of the paving |
| A car left on a court stayed in the middle of the game | It is put next to the court when a game starts (`src/game/courtCar.ts`) |
| All tennis courts were blue and green | Gibson Park's are green on red, Curtis Park's green, as in the aerial photo |

The aerial photo shows 2 m per pixel, so a court can be off by about that much. In North Revere Park it does not show a court clearly.

---

## Oak Island Railroad Crossing

Bridge Street and Oak Island Road meet at the commuter rail at street level: the height map shows street and tracks both at 3.4 m, and
the federal inventory lists it as at grade. `src/game/railCrossing.ts`.

| What | Source |
| :--- | :--- |
| Two gates, two masts with red lights to the front and back and one pair to the side, crossbucks, "2 TRACKS", bells, stop lines, pavement markings, lane dividers, "Stop here when flashing", the warnings ahead and on the side streets with "No train horn", and a surface of asphalt and timber, 25 by 30 feet | Federal crossing inventory, crossing 053862F, public domain |
| Stand-ins | Where each of them stands along the street, which follows the national rules for signs; the cabinet for the controls; an opening in the dividers at Hansen Terrace. No photo was used |

- The inventory also confirms the three bridges by Bell Circle (053858R, 053859X, 053860S): the railroad passes under all of them.
- Gates and lights are at rest: no trains run on this line in the game.
- Fences that the map draws right on the commuter rail's tracks are left out all over the city.

---

## The Way to Hill Park

What a new player passes first: the GPS leads from Shawmut Street by North Shore Road, the VFW Parkway, Beach Street, School
Street, Mountain Avenue and A Street to the courts on Fernwood Avenue. 132 homes and 3 larger buildings on these streets and on
Winthrop Avenue were matched one at a time to the street photos in the city assessor database (for reference only, none
copied; the site gives no dates). Beach Street has a section of its own.

| Place | What was wrong | Now |
| :--- | :--- | :--- |
| Mountain Avenue and the corner of A Street (45 homes) | Fronts guessed from records; several two-families turned toward the side street | Two-families with a gable over the bay, three-deckers with open porches on two floors, mansards, bungalows and ranches in their real colors, facing Mountain Avenue |
| School Street and the foot of Kimball Avenue (17 homes) | Same | The long gambrel-era house in its garden, the slate-gray one with the corner tower, the dark green mansard, two capes on brick |
| Fernwood Avenue, the rest (22 homes) | Same | Both sides from Broadway to the courts, among them the brown shingled three-decker and the yellow house with a red hipped roof |
| Around the ends of Shawmut Street (11 homes on Sagamore Street and North Shore Road) | Same | The brown and orange cottages, the white ranch on the corner, houses on the sidewalk of North Shore Road |
| Brick apartments on North Shore Road at Shawmut Street | Generic block | Three floors of red brick, white roof edge, balconies |
| Winthrop Avenue, 37 homes | Same; one insurance office drawn as a plain house | Red-trimmed and black-porched three-deckers, the corner tower at the school, the red and white house beside it, four brick-fronted ranches |
| Rossetti-Cowan Senior Center (Winthrop Avenue) | Tall generic apartment block | Two floors of dark red brick with a cream cornice |
| Shop on Winthrop Avenue near Broadway | Small house | One-story white shop with a red band |

Still a guess or simplified:

- One yellow three-decker on Winthrop Avenue is only seen at the edge of its neighbors' photos: color and height are right, the layout of
  the front is not known. One corner house there and one on Sagamore Street are photographed from the side only. A tree hides the upper floor of a
  brick-fronted house on Fernwood Avenue.
- On Sagamore Street the map has one outline for two houses. The larger one is drawn, the bungalow beside it is missing.
- The photo of the lot at the first corner of Mountain Avenue shows a lawn, but the map has a house there. It stays as a guess, since a newer record without a photo lists a
  two-family on that side.
- Houses with a second gable across the front, side wings and awnings over windows are drawn with the nearest simple shape. The senior center has no arched
  windows and its door sits in the middle instead of at the right end. The insurance office has lost its low side wing.
- No photo was found for the long shop on North Shore Road at Shawmut Street, for the homes behind the front row, and for a few on Winthrop Avenue. Winthrop
  Avenue between the park and Beachmont and beyond Beachmont Square is not done.

---

## Point of Pines

Matched to the street photos in the city assessor database and, for the new fire station, the builder's project photo
(all for reference only). Hand-built landmarks are in `src/game/pointOfPines.ts`.

| Place | What was wrong | Now |
| :--- | :--- | :--- |
| Alden A. Mills fire station (opened 2025) | Old-style block with red doors all around, behind a construction fence | Red brick, three bays of folding glass doors facing the driveway, raised wall with white letters, office corner, flag |
| Point of Pines Yacht Club | Ordinary two-story house | White clapboard, gray hipped roof, shingled arch and round navy awning with the club's name |
| Day center at 220 Lynnway | Four-story brick apartments over shops | One- and two-story hall: white-painted and red brick wing, cream siding, blue entrance canopy |
| Church hall on the Lynnway | Low white house | Long white hall with a steep dark roof over a gray lower level |
| 37 homes on Rice Ave and Witherbee Ave | Fronts guessed from records | Colors, roofs, dormers, decks, bays and doors from photos |

The backs of these buildings are in no photo and are kept plain. The day center is matched to its outline by shape and
position; its lot number was not checked on a map.

---

## Upper Broadway

Broadway north of CVS, about 450 to 701, matched to the city assessor's street photos (viewed for reference, none copied; photo dates are not shown, so a sign may have changed since). Hand-built fronts are in `src/game/upperBroadway.ts`, homes in `houseSpecs.json`. Lettering is plain, with no copied logos.

- **454**: three stories, cream over brick, with the clock tower at Fernwood Ave.
- **485, 500 and 540**: three gas stations. Their canopies (487, 502, 522) were drawn as houses; they are now open canopies with pumps, with the garage or store behind.
- **488, 510/516 and 531-535**: one story. The base map had them at 10.8 to 12.5 m. 488 keeps its map name because the photo shows a different one.
- **509 and 589**: dark brick apartments with open walkways and with side balconies.
- **549, 551, 557, 570, 575, 632**: barber shop, salon, spa, two shingled shops, bank, convenience store. The second shop at 570 has no sign because its side of the building was not confirmed.
- **653, 657, 691, 701**: small shops and markets up to the corner.
- **543, 584, 597, 603, 604, 610, 616, 619**: homes and house-like shops. The one-story stone shop beside 597 is not on the map outline and is left out.
- **Not seen**: 471, 473, 505, 507, 585, 624, the west side above 632 and the east side above 701. These keep their typical fronts. Side and rear walls are plain.
- A photo recipe now also overrules a property record that lists a house as a shop (597 Broadway, 49 Shirley Ave).

## Landmark Photo Audit

Checked against photos on the City of Revere assessor's site and Wikimedia Commons. Photos were viewed for reference only and none are stored here. Models are in `src/game/landmarkBuildings.ts` unless noted. The locked records in `verified-businesses.json` were not changed.

| Landmark | What was wrong | Now | State |
| :--- | :--- | :--- | :--- |
| City Hall | Gray stone box, wrong side to Broadway | Red brick, five arched windows, white clock tower, side porch | `matched to photo` |
| Public Library | Buff brick temple facing the parking lot | Red brick and white stone front on Beach St, rainbow steps | `matched to photo` |
| Central Fire Station | Three storeys, four plain doors, no tower | Two storeys, three arched doors, corner lookout tower | `matched to photo` |
| St. Anthony's | Tan brick | Gray fieldstone, white rose window, tile roofs, bell tower, rectory | `matched to photo` |
| State Police barracks | Plain brick block | Tile roofs, bell tower, turret, copper bay window | `matched to photo` |
| Police headquarters | Tan brick and glass block | Gray panels over brick, curved canopy, stone sign wall, three flagpoles | `matched to photo` |
| Old post office | Facing away from Broadway | White columned porch, gable, cupola, facing Broadway | `matched to photo` |
| Kelly's | White box, red sign | Angled brick stand, shingled skirt roof, white oval sign (lettering only, no logo) | `matched to photo` |
| Bianchi's | Neon stand | Low brick building, whitewashed front, black windows | `matched to photo` |
| Beachmont coffee shop | Brown shingles, three equal gables | Pale gray clapboard, four gabled bays stepping back along the street, sunburst boards, half-round windows, orange awnings | `matched to photo` |
| Wonderland footbridge (`heroLandmarks.ts`) | Glass tube under an arch | Two leaning white towers with cables, glass elevator tower | `matched to photo` |
| Wonderland garage | Drawn as an apartment block | Open parking decks with pale bands | `matched to photo` |
| Beach pavilion (`heroLandmarks.ts`) | White columns, copper dome | Slim iron posts, curled brackets, low dark roof | `matched to photo` |
| Revere Beach T entrance (`blueLine.ts`) | Dark red brick box | Brushed steel | `materials matched` |
| Oceanfront condos (`heroLandmarks.ts`) | Balconies and roof line floating in the air | Attached to the real outline | `bug fixed` |
| Immaculate Conception Church | Red brick with a tall tower | Low wide gable of gray boards over stone, timber porch, slim spire, old bell outside | `matched to photo` |
| Amaya, 50 Salt Street (`suffolkDowns.ts`) | Gray block without courtyards | Eight storeys in teal, pale gray and rust, three wings, two raised courtyards, lower blocks toward Washburn Avenue | `matched to photo` |
| Portico (`suffolkDowns.ts`) | Drawn as finished | Steel frame with two decks, tower crane and site fence, as in the summer of 2026 | `matched to photo` |
| 100 Salt Street (`suffolkDowns.ts`) | Drawn as finished | Flooded pit between rusty sheet piles; work stopped in 2023 | `matched to photo` |
| The Amp (`suffolkDowns.ts`, `suffolkGround.json`) | Empty lot | Hollow with six seat walls, wooden stage, pond, walk and young trees, measured from the published plan | `matched to photo` |
| Northgate sign (`northgate.ts`) | Two different made-up signs, neither at the real spot | One cream sign on four piers with a dark cap, two boxes of shop panels, by the drive off Squire Road | `matched to photo` |
| Northgate shop row (`northgate.ts`, tenants in `verified-businesses.json`) | Eleven shops in the wrong order, colored boxes on a gray wall, a made-up colonnade on two other buildings | Twenty shops in the order and with the widths of the leasing plan, a covered walk one can use, green canopy, taller fronts for Rainbow to Petco and for CVS | `layout from plan and aerial` |
| Northgate parking lot (`s` in `revereLots.json`) | Bare paving | Main drive between two beds with trees, footpath between hedge strips from Squire Road to Market Basket | `placed from aerial` |
| Planet Fitness, Firestone | Industrial building, "Northgate Retail Strip" | Named after the leasing plan; the buildings themselves are still plain | `named` |
| Beach clock (`beachPavilions.ts`) | Dark green and gold, on a round stone step with lamps | Slim black street clock, two white dials, "REVERE BEACH" on its crest, at its spot on the aerial photo | `matched to photo` |
| Plaza at the clock and the footbridge's landing | Bare pavement, a rail toward the sand | Concrete slabs, stairs to the sand between low walls, ball-topped handrails; a half-round plaza at the bridge | `matched to photo` |
| The eight pavilions of the beach | Closed gray sheds, and four made-up ones with stone columns | Open, iron posts with curled brackets, low hipped slate roof with a gable over the bay | `matched to photo` |
| Reinstein Bandstand | 63 m too far south, half as big again | Between its two pavilions, at the size on the map | `moved` |
| Della Russo Stadium, Park Avenue side | Concrete stand with red and navy seats and a banner | Metal stands, blue press box, brick piers and fence | `matched to photo` |

At the beach the plaza by the clock follows photos; the other two plazas with stairs were only seen from above and use the same
model. The benches, how far apart the pavilions' posts stand and the text of the notices are typical ones. The land along the beach is
still up to 2 m lower than in reality, so the stairs have fewer steps.

At Northgate no free photo of the shop fronts was found: the colors, glass, doors and lettering of the row, the porches of Burlington
and the heights of the roofs are typical ones. The panels of the tall sign are as on a photo that is a few years old, so some of the
shops on it are no longer in the row.

At Suffolk Downs the boulevard front of Amaya, the backs of its courtyards, which shop is where along Salt Street, the arm of the
crane and the lamps along the streets are typical ones. Portico has grown since the photo of summer 2026. The rest of the old racetrack
is still plain land, and the grandstand lies past the city line.

Landmark stops now use `facing` in `src/data/revereCity.ts`, so jumping to a building puts it in view.

---

## Playgrounds

Nineteen playgrounds: eight at schools or right beside them, and eleven in city, housing and neighborhood parks. Where they are and what stands in them is in `src/data/playgrounds.json`; `src/game/playgrounds.ts` builds them from the equipment in `src/game/playgroundKit.ts`.

| Source | What |
| :--- | :--- |
| Map (OpenStreetMap) | The outline and place of every playground. The fences the map draws round them, now with gates. The outline of the painted yard at the Beachmont School. |
| Aerial photos (USGS, public domain) | Lincoln: tan chips, red and blue structure, green and purple structure, swings and merry-go-round where they stand, open asphalt yard. Ciarlone Tot Lot: sand-colored pad, long brown structure, climbing dome, merry-go-round and swings in place, pale paved corner by the court. Beachmont: red and light blue painted yard round the court, gray play area by the building. Garfield: turning circle with a planted island. |
| City of Revere | Lincoln has a green and purple play structure and a merry-go-round. Which playgrounds were community builds. |
| Stand-in | Equipment, colors and surfacing everywhere else. At the four schools above: exact models, benches, tables, painted games, gate positions and the wording of the rules sign. Every fence's height and color. |

Changed because the playgrounds were in the way:

| What | Why |
| :--- | :--- |
| Parking on Ciarlone Tot Lot, Harmon Park, the Neponset St playground and the Garfield School circle | The land cover map only says "paved". Stalls, parked cars and lamp posts there are gone; so are those inside the Repucci, Paul Revere, Overlook Ridge and Lincoln yards. |
| Basketball court in Consiglia Della Russo Park | It was centered exactly on the playground's outline. The map has a playground there and no court. |
| Small diamond in Louis Pasteur Park | Same: the map has the playground there. |

State: `unverified` at street level. No street photos were checked for this pass. Surfaces follow the real slope and end in a step of up to 0.6 m where the ground drops beside them.

## Schools

Nine schools and one former school have a model of their own in `src/game/schoolBuildings.ts`, and the Garfield School has one in `src/game/garfieldSchool.ts` (walls and windows come from `src/game/schoolShell.ts`). They no longer use the generic brick block, the Greek porch or the generic signs. `src/data/schoolSites.json` marks them and replaces the outline of three that were made up; `revere-city.json` is unchanged.

Sources: outlines from OpenStreetMap (the three new ones traced and squared up by hand), roof levels, courtyards and rooftop units from public-domain USGS aerials, fronts from photos on the web that were only looked at. Heights are estimated from the number of floors.

| School | Outline | Matched to photos | Stand-in |
| :--- | :--- | :--- | :--- |
| Revere High | New, with courtyard (was a box) | White panel bands, window strips, blue sloped roof edge, brown block auditorium with lettering, entrance piers, granite name stone | Field house and link walls, back sides |
| Abraham Lincoln | New, with courtyard (was a box) | Dark brick, white roof edge, blue panels, lettering, steps, exposed lower floor | South wing as two floors, back sides |
| Beachmont / CityLab | New, with light well (was a box) | Concrete frame, yellow and blue panels, porch, gym wall and banner | South wing |
| Rumney Marsh Academy | Unchanged | Curved glass entrance, tilted roof, metal corner box, lettering | Gym and back |
| Hill | Unchanged | Tan panels over brick, dark window strips, white frames, both canopies, lettering | Gym wing |
| Anthony / Whelan | Unchanged | Tan brick with pale top floor, tall windows in the elbow, plum metal roofs, clock bay, name wall | Newhall Street side, back |
| Paul Revere | Unchanged | Two floors, stone lintels, white canopy, half-round window, purple side door | Name on the canopy, back |
| McKinley | Unchanged | Street gable, arched doors, stone lines, chimneys (old postcard and one distant photo) | Window count, back |
| Immaculate Conception | Unchanged | Red brick, rows of tall windows, name plate, blue awning | Which side has the awning |
| Mary T. Ronan (former) | Unchanged | Whole front from one photo: pediment on brick piers, arched door with the name board, iron balcony, oval windows, carved 1896 name stone, skylights, iron fence. Roof, side gables, chimneys and the two front trees from the aerial | Windows on the sides, back and side gables, the back door, the plants in the front beds |

Two old map labels came off at the owner's request, with `noName` in `src/data/verified-businesses.json`: "Garfield Magnet School" on a tower on Ocean Ave (the school is at 176 Garfield Ave) and "Pasteur School" on a house at 102 Dolphin Ave. The tower is now a plain tower and the house a two-family home, both stand-ins.

The locked record of 154 Bradstreet Ave was opened at the owner's request on 2026-12-24. The map called it "Broad Street Avenue School"; it was built in 1896 as the Bradstreet Avenue School, was later named for its principal Mary T. Ronan, and has been senior housing since 1981 (National Register #82000485). `former` in the record takes its school kind and brand away, so the GPS search calls it a historic building, and drops the old point on the map. Two fences the map drew right on its walls are left out.

---

## Completed Street View Audit Fixes (`facingOutliers`: 9 → 0)

| Address | Building / Brand | Corridor | Fix Applied (`verified-businesses.json`) | State |
| :--- | :--- | :--- | :--- | :--- |
| `330 Broadway` | Santander Bank (`santander`) | `broadway` | Rotated storefront to face Broadway (`f=-0.90 → 1.13`), switched to 1-story warm red brick (`h=5.0m`, `wc=0x9b4447`). | `verified` |
| `388;396;398 Broadway` | Volare Restaurant & Bar (`volare`) | `broadway` | Lowered from fake 3-story brick (`11.8m`) to real 1-story cream stucco (`h=5.2m`, `wc=0xe4dfd4`), revealing Fire HQ hose tower behind it. | `verified` |
| `334 / 333 / 325 Broadway` | Downtown Retail Blocks | `broadway` | Corrected 2–3× inflated GIS heights (`14.5m/14.5m/10.5m → 5.0m/8.4m/4.8m`) and matched real stucco & dark-brown brick facades. | `verified` |
| `118;122 Broadway` | Murray's Tavern (`murrays`) | `broadway` | Aligned facing vector toward Broadway (`f=-1.45 → 0.87`), real 1-story height (`4.8m`), dark burgundy brick (`wc=0x5c3632`). | `verified` |
| `309 American Legion Highway` | Rodeway Inn (`rodeway`) | `vfw-everett` | Flipped 180° (`f=1.19 → -1.95`) so motel windows, sign & porte-cochère face highway instead of blank rear wall; 2-story warm red brick (`h=7.8m`, `a=5`, `wc=0x7b443b`). | `verified` |
| `192–210 Shirley Avenue` | Esquite, Elks Lodge, Ocean Liquor & South Strip | `shirley-ave` | Preserved Esquite corner storefront (`f=-1.74`, guarded by `shirley-ave` golden anchor), raised Elks Lodge to 2-story red brick (`8.6m`), lowered Ocean Liquor (`11.8m → 4.8m` light tan) & south strip (`7.9m → 4.8m` burgundy brick). | `verified` |
| `410 Revere Beach Boulevard` | Kelly's Roast Beef (`kellys`) | `revere-beach` | Aligned facing vector east-southeast toward Revere Beach Blvd & ocean (`f=-1.19 → 1.06`). | `verified` |
| `15 Squire Road` | Sunoco (`sunoco`) | `northgate` | Oriented convenience store south toward Squire Rd (`f=2.63 → 0.06`, `h=4.6m`, `wc=0xd6cfc2`). | `verified` |
| `630 Squire Road` | Speedway (`speedway`) | `northgate` | Oriented store toward Squire Rd (`f=-0.91 → 2.75`, `h=4.8m`, `wc=0xd8d3ca`). | `verified` |
| `5 Everett Street` | Pizza Hut (`pizzahut`) | `vfw-everett` | Oriented strip toward Everett St (`f=0.51 → -1.82`, `h=5.0m`, `wc=0xc8bfb4`). | `verified` |
| `154 Bradstreet Ave` & `176 Garfield Ave` | Former Ronan School & Garfield School | `beachmont`, `central-revere` | Fixed inverted school facing vectors (`f=2.56 → -0.51` and `f=2.79 → -1.52`). | `verified` |

---

## Broadway and Beach Street, End to End

The rest of both streets, one building at a time, after the street photos in the city assessor's public database (viewed December 2026 for
reference; none are stored). 174 buildings, 72 on Broadway and 102 on Beach Street; two of them are shop rows that were matched before and are
now split up. Specs are in `houseSpecs.json` and `blockSpecs.json` by map position, 32 lettered signs in `shopSigns.json`.

| Stretch | What was wrong | Now |
| :--- | :--- | :--- |
| Broadway, City Hall up from the Parkway | Garages, shops and offices as one- to four-story guesses; a two-story dentist as a cottage | Garage doors, corner shops, the white townhouses, the brick apartments and the clapboard building at Beach Street from photos |
| Broadway, the shop rows by the fire station | Three long outlines, each one gray or brown shop | Split into the shops that are there, each with its own wall, sign and height; the three-story market and the diner on its corner |
| Broadway, from the school to New Deal Fruit | Homes and shops by record only | 42 homes and shops: turned to Broadway where the map faced the side street, porches and bays on the right side, the hillside houses |
| Broadway, by the bridge | Plain sheds and boxes | The motorcycle shop, two garages with their doors, three homes |
| Beach Street, Broadway to School Street | Guessed fronts | 33 buildings: picket fences and porches, the twin-turret house, the shingled colonial, the old store row |
| Beach Street, Eustis Street to Bell Circle | Guessed fronts | 21 buildings: homes, the brick house at the corner, the hair salon, the stone shopfront |
| Beach Street, North Shore Road to Shirley Avenue | Guessed fronts | 48 homes and apartment houses: the row of three-deckers with porches on all floors, both mansard houses, the brick corner |

- New in the drawing code, because these streets are full of them: a shopfront under a gabled house (`shop`), a closed ground-floor porch
  under open ones (`deckRoom: "ground"`), garage bays (`garage`), long balconies on shop buildings, several shops in one outline (`parts`), a front
  wall behind the outline (`back`). For other streets: a gable over a bay (`bayGable`), bays in the upper color (`bayWall2`) and brick or
  stone on the front only (`facing`). Homes and shops described before come out exactly as they did.
- An unbranded shop with a photo is now drawn from it. Before, shops with a name on the map always got the made-up shop model.
- **Simplified:** a few cross gables are drawn as a dormer, clipped gables as plain ones, arched windows as straight ones; carports are left
  out. The map's names stay where a photo shows another shop (the bakery by New Deal Fruit, the insurance office).
- **Still a guess:** the new apartments across from the dance studio and near the end of Beach Street (the photos show the lots before they were
  built), the taxi garage (only a small shed on the map), two buildings beside the Parkway end that are missing on the map (a five-story brick
  apartment house and a motorsports store), the dental office, the big city building near Pleasant Street, the house church by the First Baptist
  Church, and side and rear walls everywhere. The front of the maroon office by the Parkway may face the wrong way.
- The two shop rows with a locked brand (the cafe and the pizzeria by the fire station) were left alone.

## Roofs of the Whole City, from the Air

Most homes have no street photo yet, so their look is a guess from the property records. The state's public 2025 aerial photo (MassGIS, viewed
in its MassMapper in December 2026; none of it is stored) shows their real roofs. For 8,920 homes the kind of roof was read from it, twice and
independently, a third time where the two readings differed. `src/data/homeRoofs.json` holds kind, dormers, solar panels and color by map position.

- `guessSpec` in `revereHouses.ts` throws the dice again until the guess fits the roof, so windows, doors and porches go with it. Homes in
  `houseSpecs.json` keep their own roof and only get their solar panels from here.
- **How good:** 840 homes known from street photos were hidden among the others. The kind of roof was right for 77 % of them; the guess before was
  right for 49 %. Some of the rest are roofs of several kinds, where both answers are partly right. The fronts are still a guess.
- **New:** solar panels, on about 1,450 homes. They lie on the slope that faces south most, which is not always where they really are.
- **Gone:** 52 homes and garages where the photo shows a lawn, a pool, parked cars or a building site (`goneBuildings.ts`).
- **Not to be told from above:** a gambrel from a gable, a mansard from a hipped roof, so the guess decides there. About 115 roofs are hidden by
  trees or shadow.
- `python3 scripts/coverage.py` counts these homes apart from those matched to street photos.

## Garages, Front Gables, Carports

Ranches, raised ranches and split levels could only be told roughly. `HouseSpec` in `revereHouses.ts` now also knows garage doors at ground level, gables on the
front of a roof, parts of a front in brick, stone or siding, carports, lower or set-back parts with a roof of their own, corner porches, a second front door,
front doors at ground level on hillsides, double doors, a portico, stone walls, awnings, open terraces, stairs along the front or the side, arches, balconies,
chimneys, roof strips between two floors and forward parts with a roof of their own. The first floor of a described home follows the ground at its front.
Churches without a model of their own can be described as gabled halls (`kind: 'church'`, `gabledHalls.ts`).
Also clipped gables, an upper floor that overhangs, door hoods, tall dormers on hip roofs, wide and side garages, ramps, corner towers, iron porch posts,
Dutch colonials, a second roof behind the front one, saltboxes, a set-back top floor, half-timbering, glass doors and solar panels.
Also shutters beside bow windows, porches along a side wall or around a corner, gables in another material, half-round windows and rail fences.
Also side dormers and cross gables, balconies in gables, stucco, skylights, bays in side walls, cellar windows, and garden and retaining walls along the
sidewalk (`yardWall`), which shape the hills. Side fences are drawn only where a photo shows them; guessed homes have few.
Also shrubs and hedges along the front, small side entries and sun rooms, chimneys where the photo shows them, thick columns under a roof that reaches out,
doors in the side of a forward part, dormers that go up from the wall, and recessed entries with or without a window over the door.
Also narrow panes and lights around front doors, window frames in their own color, lattice and boards in color, the side of the roof with the solar panels,
stairs up to a deck on the upper floor, two flights on one landing, posts under door hoods and balconies, a room on top of a porch, and halls with hipped
roofs, colored fields and awnings.
Not yet: pitched roofs on long townhouse rows, stepped parapets, a porch across two house parts, barn-roof gables that start at the living floor, dormers
with curved roofs, curved porches, half-round drives, round corner towers, fuel canopies without a building behind them.

## Next `unverified` Queue

- **Upper Broadway gaps**: numbers with no usable photo, listed under "Upper Broadway".

---

## Workflow for Street View Fixes

1. **Feed an observation** (e.g. *"240 Broadway is 1 story, brick, faces east"*, or drop a reference image in `reference/<corridor>/`).
2. **Apply the fix in `src/data/verified-businesses.json`** with `"locked": true`, exact `match.centroid`, `source`, `corridor`, and `notes` (do not overwrite locked entries unless explicitly requested).
3. **Run fast gate**: `npx tsc --noEmit && npm run verify:city`. If facing outliers or counts improved, tighten the ratchet with `npm run verify:city -- --update-baseline`.
4. **Verify visually (scoped)**: `npm run build && npm run verify:visual -- --corridor <corridor>`. Update the golden PNG (`--update`) once the new frame matches Street View.
5. **Update this ledger**: move the item from `needs-fix` / `unverified` → `verified` with its `verified-businesses.json` record ID and golden anchor ID.
