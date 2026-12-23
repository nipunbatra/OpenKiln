/** Bibliography. Every sourced parameter refers to one of these keys. */
export interface Source { short: string; full: string; url: string }

export const SOURCES = {
  CSE2017: {
    short: 'CSE 2017',
    full: 'Yadav N. K., Kumar R. (2017). Zigzag Kilns: A Design Manual. Centre for Science and Environment, New Delhi.',
    url: 'https://www.cseindia.org/zigzag-kilns-a-design-manual-8525',
  },
  BEE2022: {
    short: 'BEE 2022',
    full: 'Greentech Knowledge Solutions, EGSPL (2022). Energy & Resource Mapping of MSME Brick Sector. Bureau of Energy Efficiency, New Delhi.',
    url: 'https://beeindia.gov.in/sites/default/files/Brick_sector_Energy_Mapping.pdf',
  },
  GKS2012: {
    short: 'GKS 2012',
    full: 'Greentech Knowledge Solutions, Enzen, University of Illinois (2012). Brick Kilns Performance Assessment: A Roadmap for Cleaner Brick Production in India.',
    url: 'https://www.catf.us/wp-content/uploads/2019/10/Brick_Kilns_Performance_Assessment.pdf',
  },
  NEPAL: {
    short: 'Nepal manual',
    full: 'Design Manual for Improved Brick Kilns in Nepal: induced and natural draught zigzag kilns.',
    url: 'https://weadapt.org/wp-content/uploads/2023/05/design_manual_brick_kilns_nepal.pdf',
  },
  GIZ2023: {
    short: 'GIZ 2023',
    full: 'GIZ (2023). Guidance Document on Environmental Technologies for Brick Kilns in India.',
    url: 'https://www.giz.de/sites/default/files/media/pkb-document/2025-11/2023-brick-kilns-india-guidance-document.pdf',
  },
  FACTSHEET: {
    short: 'SDC factsheet 1',
    full: 'Factsheets about Brick Kilns in South and South-East Asia, No. 1: Fixed Chimney Bull’s Trench Kiln.',
    url: 'https://www.shareweb.ch/site/Climate-Change-and-Environment/about%20us/about%20gpcc/Documents/01%20Fixed%20Chimney%20Bulls%20Trench%20Kiln%20(FCBTK).pdf',
  },
  CPCB2015: {
    short: 'CPCB 2015',
    full: 'Kamyotra J. S. (2015). Brick Kilns in India. Central Pollution Control Board, presentation at the Anil Agarwal Dialogue.',
    url: 'https://cdn.cseindia.org/docs/aad2015/11.03.2015%20Brick%20Presentation.pdf',
  },
  BEEZZ: {
    short: 'Cleaner Kilns',
    full: 'Towards Cleaner Brick Kilns in India: a win-win approach based on Zigzag firing technology. Greentech Knowledge Solutions (hosted by BEE SIDHIEE).',
    url: 'https://sidhiee.beeindia.gov.in/pdf/bricks/7.pdf',
  },
  LEBRUN: {
    short: 'Le Brun',
    full: 'Framework for the Energetic Assessment of South and South-East Asia Fixed Chimney Bull’s Trench Kiln (abstract and figure captions consulted).',
    url: 'https://www.researchgate.net/publication/305790589',
  },
} as const satisfies Record<string, Source>;

export type SourceKey = keyof typeof SOURCES;
