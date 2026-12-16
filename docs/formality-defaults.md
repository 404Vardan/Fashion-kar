# Formality Defaults Table (`v1.1.0`, `D-018.5`)

Assigned per category and subcategory in [api/config/formality_defaults.json](../api/config/formality_defaults.json) (`0` = lounge/athletic, `1` = casual, `2` = smart casual, `3` = semi-formal/festive, `4` = formal/ceremonial). AI or user edits may override any default.

| Category | Slot | Family | Default | Subcategory Overrides |
|---|---|---|---:|---|
| `shirt` | top | western | 2 | `dress_shirt`: 3, `oxford`: 2, `overshirt`: 1, `linen_shirt`: 2 |
| `t_shirt` | top | western | 1 | `crew_neck`: 1, `v_neck`: 1, `oversized_tee`: 1, `henley`: 1 |
| `polo` | top | western | 1 | `knit_polo`: 2, `pique_polo`: 1 |
| `blouse` | top | western | 2 | `button_down`: 3, `peplum`: 2, `wrap_top`: 2 |
| `crop_top` | top | western | 1 | `ribbed`: 1, `tank`: 1, `halter`: 2 |
| `sweater` | top | western | 2 | `pullover`: 2, `turtleneck`: 3, `knit_vest`: 2 |
| `hoodie` | top | western | 0 | `pullover_hoodie`: 0, `zip_hoodie`: 0, `sweatshirt`: 1 |
| `jeans` | bottom | western | 1 | `slim_jeans`: 2, `straight_jeans`: 1, `wide_leg_jeans`: 1, `baggy_jeans`: 1 |
| `trousers` | bottom | western | 2 | `chinos`: 2, `pleated_trousers`: 3, `relaxed_trousers`: 2, `formal_trousers`: 3 |
| `cargo_pants` | bottom | western | 1 | `utility_cargo`: 1, `parachute_pants`: 1 |
| `shorts` | bottom | western | 1 | `chino_shorts`: 1, `denim_shorts`: 1, `athletic_shorts`: 0 |
| `skirt` | bottom | western | 2 | `mini_skirt`: 1, `midi_skirt`: 2, `maxi_skirt`: 2, `pleated_skirt`: 2 |
| `joggers` | bottom | western | 1 | `joggers`: 1, `track_pants`: 0 |
| `leggings` | bottom | universal | 0 | — |
| `dress` | one_piece | western | 2 | `casual_dress`: 1, `midi_dress`: 2, `maxi_dress`: 2, `cocktail_dress`: 3 |
| `jumpsuit` | one_piece | western | 2 | `utility_jumpsuit`: 1, `romper`: 1, `formal_jumpsuit`: 3 |
| `jacket` | outer | western | 2 | `denim_jacket`: 1, `bomber`: 1, `leather_jacket`: 2, `puffer`: 1, `overshirt_jacket`: 1 |
| `blazer` | outer | western | 3 | `structured_blazer`: 3, `relaxed_blazer`: 2, `tweed_blazer`: 3 |
| `coat` | outer | western | 3 | `trench_coat`: 3, `overcoat`: 3, `wool_coat`: 3 |
| `cardigan` | outer | western | 2 | `knit_cardigan`: 2, `cropped_cardigan`: 2 |
| `kurta` | top | indian | 2 | `straight_kurta`: 2, `anarkali_kurta`: 3, `short_kurta`: 2, `pathani_kurta`: 2 |
| `choli` | top | indian | 3 | `lehenga_choli`: 4, `saree_blouse`: 3, `indo_western_blouse`: 3 |
| `short_kurti` | top | indian | 2 | `chikankari_kurti`: 2, `printed_kurti`: 1 |
| `saree` | one_piece | indian | 3 | `silk_saree`: 4, `cotton_saree`: 2, `organza_saree`: 3, `pre_draped_saree`: 3 |
| `ethnic_gown` | one_piece | indian | 3 | `anarkali_gown`: 3, `indo_western_gown`: 3 |
| `lehenga_skirt` | bottom | indian | 4 | `bridal_lehenga`: 4, `festive_lehenga`: 3, `indo_western_lehenga`: 3 |
| `salwar` | bottom | indian | 2 | `patiala`: 2, `afghani_salwar`: 2 |
| `churidar` | bottom | indian | 3 | `cotton_churidar`: 2, `silk_churidar`: 3 |
| `palazzo` | bottom | indian | 2 | `flared_palazzo`: 2, `straight_palazzo`: 2 |
| `dhoti_pants` | bottom | indian | 3 | `festive_dhoti`: 3, `draped_dhoti`: 3 |
| `pyjama` | bottom | indian | 2 | `kurta_pyjama`: 2, `straight_pyjama`: 2 |
| `sherwani` | outer | indian | 4 | `classic_sherwani`: 4, `achkan`: 4, `indo_western_sherwani`: 4 |
| `nehru_jacket` | outer | indian | 3 | `bundi_vest`: 3, `embroidered_nehru`: 3 |
| `bandhgala` | outer | indian | 4 | `jodhpuri_suit_jacket`: 4, `velvet_bandhgala`: 4 |
| `dupatta` | accessory | indian | 3 | `banarasi_dupatta`: 4, `organza_dupatta`: 3, `phulkari_dupatta`: 3 |
| `juttis` | footwear | indian | 3 | `embroidered_jutti`: 3, `leather_mojari`: 3 |
| `kolhapuris` | footwear | indian | 2 | `classic_kolhapuri`: 2, `heeled_kolhapuri`: 2 |
| `potli` | bag | indian | 3 | `embroidered_potli`: 4, `batua`: 3 |
| `sneakers` | footwear | universal | 1 | `minimal_leather`: 2, `chunky`: 1, `running_lifestyle`: 0, `canvas`: 1 |
| `loafers` | footwear | universal | 3 | `penny_loafer`: 3, `derby`: 3, `oxford_shoe`: 4, `mule`: 2 |
| `heels` | footwear | universal | 3 | `block_heel`: 2, `stiletto`: 4, `kitten_heel`: 3, `wedge`: 2 |
| `sandals` | footwear | universal | 1 | `strappy_sandal`: 2, `slides`: 0, `flats`: 1 |
| `boots` | footwear | universal | 2 | `chelsea_boot`: 3, `combat_boot`: 1, `ankle_boot`: 2 |
| `backpack` | bag | universal | 1 | `everyday_backpack`: 1, `leather_backpack`: 2 |
| `handbag` | bag | universal | 2 | `shoulder_bag`: 2, `satchel`: 3, `clutch`: 3 |
| `sling_bag` | bag | universal | 1 | `crossbody`: 1, `belt_bag`: 1 |
| `tote` | bag | universal | 2 | `canvas_tote`: 1, `structured_tote`: 2 |
| `watch` | accessory | universal | 2 | `analog_minimal`: 3, `chronograph`: 2, `smartwatch`: 1 |
| `belt` | accessory | universal | 2 | `leather_belt`: 3, `woven_belt`: 1 |
| `sunglasses` | accessory | universal | 1 | `wayfarer`: 1, `aviator`: 1, `cat_eye`: 2, `rectangular`: 1 |
| `jewellery` | accessory | universal | 3 | `earrings`: 3, `necklace`: 3, `bangles`: 3, `ring`: 2 |
| `scarf` | accessory | universal | 2 | `silk_scarf`: 3, `wool_stole`: 2 |
| `cap` | accessory | universal | 0 | `baseball_cap`: 0, `bucket_hat`: 0, `beanie`: 0 |
| `tie` | accessory | universal | 3 | `necktie`: 3, `bow_tie`: 4 |
