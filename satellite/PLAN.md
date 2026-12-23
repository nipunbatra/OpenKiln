# Synthetic overhead imagery of brick kilns: plan

Status: first draft, 23 December 2026. Labels: **[P]** published, with source; **[O]** observation by N. Batra, not yet seen as numbers here; **[A]** assumption.

## Question

Detectors trained on kilns in one region lose accuracy in another (Punjab to Bengal **[O]**). Two questions follow.

1. **Diagnosis.** Which differences cause the loss: kiln type and shape, yard layout, soil colour, fields, clutter, season, or the sensor?
2. **Remedy.** Do synthetic images of the target region reduce the loss on held-out *real* tiles, compared with cheaper alternatives?

Published results show both effects. On SentinelKilnDB, RT-DETR gives class-agnostic mAP50 of 84.7 in Uttar Pradesh, 75.6 in Punjab (Pakistan) and 61.5 in Dhaka; RoI Transformer falls from 63.8 to 13.7. A detector trained on winter 2024 gives 79.2 on winter 2023, but 55.6 to 60.2 on the other seasons of 2024 **[P1]**. In a leave-one-region-out test on 4.77 m Planet imagery, weighted mAP was 0.04 to 0.32, against 0.71 within region **[P2]**.

## Prior work, and what is new

| Work | Finding | Use here |
|---|---|---|
| Synthinel-1 [P3] | Virtual cities raised cross-city IoU by 4 to 20% (relative) | Synthetic data helps mostly out of domain |
| SIMPL [P4] | Aircraft models on real backgrounds; synthetic only matched 25 to 50 real examples for some classes; the gain vanished near 150 | Always compare with a few labelled target tiles |
| Kornfein et al. [P5] | Real turbines blended onto unlabelled target backgrounds; cross-region AP rose from 0.79 by about 0.065 | The baseline to beat |
| Geo-typical labels [P6] | Procedural cities matched to the target layout helped; generic synthetic sets often hurt | Layout must match the region |
| Attribute-wise synthetic tests [P7] | Generated images used to find weak scene types; edits also changed unrelated content | A 3D scene can change one factor exactly |

New here, as far as this search shows: a kiln works modelled from engineering dimensions; one scene seen by drone, 0.5 m and 10 m sensors; and exact single-factor swaps used to explain a measured regional loss. The search was not systematic and must be repeated before any claim in a paper.

## Factors

Each factor takes its own region and its own random stream, so one can change while everything else stays in place.

| Factor | Contents |
|---|---|
| kiln | type mix, size, share of open trench, chimney, outer ramps |
| yard | drying yards, stacks, clay mounds, sheds |
| soil | colour of soil, brick dust, ash, water |
| fields | parcel size and shape, crop mix |
| clutter | hamlets, trees, ponds, plantations |
| calendar | firing or idle, crop stage, flooding |
| acquisition | sun, haze, off-nadir angle, sampling, blur, noise, colour processing |

Label convention (what the box encloses) and class balance are varied in the label writer and the sampler, not in the scene.

Season facts: kilns fire from about mid-November to mid-May in West Bengal and mid-December to mid-June in Punjab [P2]. Wheat is harvested in April and May in Punjab, summer rice in April and May in West Bengal [P8].

## Generator

One 3D site is built in Blender and photographed with any camera (drone, 0.3 to 1 m satellite, Sentinel-2). Circuits, wall heights, chimney heights and brick positions come from the OpenKiln core. The sun follows date, time and latitude. The Sentinel-2 model uses the modulation and noise in ESA's quality report [P9]. Output: picture, oriented boxes (YOLO and DOTA formats), and a record of every parameter.

## Experiments

Metric: mAP50 and mAP50-95 per class on real target tiles, three seeds, with bootstrap intervals over tiles grouped by place. Also recall by kiln type and false positives per km².

**E0, reproduce the loss.** Train on the source, test on both regions, same detector and splits as the lab.

**E1, diagnosis.** Score the source detector on synthetic pairs that differ in one factor (7 single swaps, plus the full swap). Then check on real data: match real target tiles on the factor blamed, and see whether the loss shrinks as predicted.

**E2, remedy.** Same training budget for every arm:

1. source only
2. source + standard augmentation
3. source + colour and style matching to unlabelled target tiles
4. source + real source kilns blended onto target backgrounds (as in [P5])
5. source + rendered kilns blended onto target backgrounds
6. source + fully synthetic target scenes
7. source + 10, 25, 50, 100 labelled target tiles, with and without 6
8. remote-sensing foundation backbone, with 1 and with the best of 4 to 6

**What counts as failure.**
- Arm 5 or 6 closes less than a quarter of the E0 loss, or is no better than arm 4. The 3D model would then not be worth its cost for training.
- 25 labelled target tiles do as well as arm 6. Labelling would then be the better advice.
- E1 blames a factor that real matched tiles do not confirm. The renderer could then not be used as a diagnostic.
- A classifier separates real and synthetic crops almost perfectly *and* the synthetic arms give no gain.

## Data needed

The lab's splits and one trained detector; how Sentinel-2 bands were scaled to 8 bits; the rule for drawing boxes; 200 to 500 unlabelled target tiles with coordinates and dates; matched high-resolution tiles, for private measurement of colour, spacing and size.

## Risks

- **Appearance is set by eye so far.** Colours, stripe spacing and densities were tuned against a few real tiles. They must be measured, on tiles that are not in the test set.
- **Leakage.** Tuning on target test tiles would inflate any gain. Keep separate tiles for tuning.
- **Cost.** One 512-pixel view takes minutes on two CPU cores. A training set needs a GPU.
- **Licences.** SentinelKilnDB is CC BY-NC 4.0 on Hugging Face, while its GitHub page says CC BY-NC-SA 4.0. Google and Esri pictures cannot be redistributed. None of these is stored in this repository.

## Order of work

1. Measure real tiles and replace the assumed ranges. 2. E0. 3. E1 with about 500 places and 7 swaps. 4. Decide from E1 which factors the training set must cover. 5. E2.

## Sources

- P1: SentinelKilnDB, NeurIPS 2025 Datasets and Benchmarks, poster and slides: <https://neurips.cc/virtual/2025/poster/121530>, data: <https://huggingface.co/datasets/SustainabilityLabIITGN/SentinelKilnDB>
- P2: Space to Policy: <https://arxiv.org/abs/2412.04065>. State counts by kiln type: Eye in the Sky, <https://arxiv.org/abs/2406.10723>
- P3: <https://arxiv.org/abs/2001.05130>
- P4: <https://arxiv.org/abs/2106.15681>
- P5: <https://doi.org/10.1017/eds.2023.33>
- P6: <https://arxiv.org/abs/2507.16657>
- P7: <https://arxiv.org/abs/2607.02718>
- P8: Crop harvest seasons, Department of Agriculture: <https://desagri.gov.in/wp-content/uploads/2021/04/Appendix.pdf>
- P9: Sentinel-2 L1C Data Quality Report, March 2024: <https://sentinel.esa.int/documents/d/sentinel/ompc-cs-dqr-001-02-2024-i97r0-msi-l1c-dqr-march-2024>
