export type SalesCrmBatch = "BATCH_1_CPA" | "BATCH_1_GROUP" | "BATCH_2_SOUTH_ASIAN";

export type SalesCrmStage =
  | "NOT_STARTED"
  | "TOUCH_1_SENT"
  | "TOUCH_2_SENT"
  | "TOUCH_3_SENT"
  | "REPLIED"
  | "PILOT_TRIAL"
  | "WON_PAYING"
  | "CLOSED_LOST";

export interface SalesCrmSeedAccount {
  readonly id: string;
  readonly batch: SalesCrmBatch;
  readonly segment: string;
  readonly companyName: string;
  readonly websiteUrl: string;
  readonly geography: string;
  readonly stateCode: string;
  readonly decisionMaker: string;
  readonly conceptsSummary: string;
  readonly estRooftops: number;
  readonly targetUrl: string;
  readonly emailSubject: string;
  readonly emailBody: string;
  readonly dmBody: string;
}

function buildCpaAccount(input: {
  id: string;
  companyName: string;
  websiteUrl: string;
  geography: string;
  stateCode: string;
  decisionMaker: string;
  greetingName: string;
  conceptsSummary: string;
  estRooftops: number;
  hookLine: string;
}): SalesCrmSeedAccount {
  return {
    id: input.id,
    batch: "BATCH_1_CPA",
    segment: "Hospitality CPA / Bookkeeping",
    companyName: input.companyName,
    websiteUrl: input.websiteUrl,
    geography: input.geography,
    stateCode: input.stateCode,
    decisionMaker: input.decisionMaker,
    conceptsSummary: input.conceptsSummary,
    estRooftops: input.estRooftops,
    targetUrl: "https://cashcall.io/partners",
    emailSubject: `$119/loc wholesale AP + ±$0.02 QBO sync for ${input.companyName}'s restaurant clients`,
    emailBody: [
      `Hi ${input.greetingName},`,
      "",
      `${input.hookLine}`,
      "",
      `We operate 35+ restaurant rooftops across GA, TX, NJ, PA, and FL and built CashCall (https://cashcall.io/partners) to eliminate manual broadliner invoice entry while protecting client food margins:`,
      `- Auto-captures Sysco, US Foods, PFG, Restaurant Depot & specialty purveyor invoices and flags silent price creep line-by-line`,
      `- Syncs clean GL-mapped bills to QuickBooks Online / Xero within ±$0.02`,
      `- Dedicated isolated database & per-tenant encryption key per restaurant client (zero distributor data resale)`,
      `- Wholesale CPA partner tier: $119/location/month with a free 30-day pilot on 1–3 client rooftops`,
      "",
      `Open to testing a free 30-day pilot on 1–2 client locations this month?`,
      "",
      `Best regards,`,
      `Syam Ameya`,
      `Founder & CEO | CashCall`,
      `founder@cashcall.io · https://cashcall.io/partners`
    ].join("\n"),
    dmBody: `Hi ${input.greetingName} — fellow 35+ unit restaurant operator (GA/TX/NJ/PA/FL). Big fan of ${input.companyName}'s hospitality focus. We built CashCall for automated Sysco/US Foods/Depot invoice capture, overcharge alerts & ±$0.02 QBO sync at $119/loc/mo CPA wholesale (isolated DB per client): https://cashcall.io/partners — open to a free 30-day pilot on 1–2 client stores?`
  };
}

function buildGroupAccount(input: {
  id: string;
  batch: "BATCH_1_GROUP" | "BATCH_2_SOUTH_ASIAN";
  segment: string;
  companyName: string;
  websiteUrl: string;
  geography: string;
  stateCode: string;
  decisionMaker: string;
  greetingName: string;
  conceptsSummary: string;
  estRooftops: number;
  localHook: string;
}): SalesCrmSeedAccount {
  return {
    id: input.id,
    batch: input.batch,
    segment: input.segment,
    companyName: input.companyName,
    websiteUrl: input.websiteUrl,
    geography: input.geography,
    stateCode: input.stateCode,
    decisionMaker: input.decisionMaker,
    conceptsSummary: input.conceptsSummary,
    estRooftops: input.estRooftops,
    targetUrl: "https://cashcall.io/audit-free",
    emailSubject: `Peer operator note — free 30-day vendor overcharge check for ${input.companyName}`,
    emailBody: [
      `Hi ${input.greetingName},`,
      "",
      `${input.localHook}`,
      "",
      `Across our own 35+ rooftops in GA, TX, NJ, PA, and FL, we built CashCall (https://cashcall.io) to eliminate the two biggest leaks between the kitchen and the P&L:`,
      `1. Catches silent vendor price creep across broadliners, Restaurant Depot & specialty purveyors — and drafts 1-tap vendor credit disputes`,
      `2. Sends a 6:00 AM daily profit brief showing exact owner earnings ($/day) & gross margin % per store — synced cleanly to QuickBooks Online (±$0.02) inside a private isolated database`,
      "",
      `No sales call needed: click through the 30-second interactive sandbox at https://cashcall.io/sandbox, or drop 1–10 recent invoices into https://cashcall.io/audit-free for an instant quantified overcharge report.`,
      "",
      `Best regards,`,
      `Syam Ameya`,
      `Founder & CEO | CashCall`,
      `founder@cashcall.io · https://cashcall.io/audit-free`
    ].join("\n"),
    dmBody: `Hi ${input.greetingName} — fellow 35+ unit operator across GA/TX/NJ/PA/FL. Big respect for ${input.companyName} (${input.conceptsSummary})! We built CashCall to spot silent vendor price creep + text a 6:00 AM daily profit ($/day) & gross margin brief. 30-sec no-login sandbox: https://cashcall.io/sandbox — or drop a recent invoice for a free overcharge check: https://cashcall.io/audit-free`
  };
}

export const SALES_CRM_SEED_ACCOUNTS: readonly SalesCrmSeedAccount[] = [
  // =========================================================================
  // BATCH 1A — 10 US HOSPITALITY CPA & RESTAURANT BOOKKEEPING FIRMS
  // =========================================================================
  buildCpaAccount({
    id: "crm_cpa_01_patrick",
    companyName: "Patrick Accounting",
    websiteUrl: "https://patrickaccounting.com",
    geography: "Memphis, TN / National",
    stateCode: "TN",
    decisionMaker: "Matthew (Matt) Patrick, CPA — Founder & President",
    greetingName: "Matt",
    conceptsSummary: "Fixed-fee QBO & multi-unit restaurant CPA practice",
    estRooftops: 25,
    hookLine: "Big fan of Patrick Accounting's fixed-fee hospitality accounting model for multi-unit QBO restaurant groups."
  }),
  buildCpaAccount({
    id: "crm_cpa_02_overeasy",
    companyName: "Over Easy Office",
    websiteUrl: "https://overeasyoffice.com",
    geography: "National Remote",
    stateCode: "US",
    decisionMaker: "Aaron Kavulich & Julie Averona (Managing Partners) · Xavier Mariezcurrena & Tony Aiazzi",
    greetingName: "Aaron & Julie",
    conceptsSummary: "100% restaurant-only back-office & bookkeeping firm",
    estRooftops: 30,
    hookLine: "Love what Over Easy Office has built as a dedicated restaurant-only back-office accounting team."
  }),
  buildCpaAccount({
    id: "crm_cpa_03_windham",
    companyName: "Windham Brannon",
    websiteUrl: "https://windhambrannon.com",
    geography: "Atlanta, GA",
    stateCode: "GA",
    decisionMaker: "Hospitality & Restaurant Practice Leadership",
    greetingName: "Windham Brannon Hospitality Team",
    conceptsSummary: "Atlanta multi-unit hospitality & restaurant CPA advisory",
    estRooftops: 20,
    hookLine: "We operate right here in Metro Atlanta alongside our multi-state group and admire Windham Brannon's dedicated hospitality CPA practice."
  }),
  buildCpaAccount({
    id: "crm_cpa_04_cjgroup",
    companyName: "Cornwell Jackson / The CJ Group",
    websiteUrl: "https://thecjgroup.com",
    geography: "Dallas / Plano, TX",
    stateCode: "TX",
    decisionMaker: "Restaurant Back-Office & Advisory Practice Leader",
    greetingName: "CJ Group Restaurant Advisory Team",
    conceptsSummary: "DFW dedicated restaurant back-office accounting & CPA practice",
    estRooftops: 20,
    hookLine: "We operate right nearby in Frisco/DFW and saw The CJ Group's dedicated Dallas restaurant back-office practice."
  }),
  buildCpaAccount({
    id: "crm_cpa_05_shanley",
    companyName: "Shanley Business Advisors",
    websiteUrl: "https://shanleybusinessadvisors.com",
    geography: "Florida / Remote",
    stateCode: "FL",
    decisionMaker: "Tom Shanley — Founder",
    greetingName: "Tom",
    conceptsSummary: "Operator-led Toast/Square/Clover restaurant advisory",
    estRooftops: 15,
    hookLine: "Huge respect that Shanley Business Advisors is led by an actual restaurant operator serving Toast, Square & Clover restaurants in Florida and beyond."
  }),
  buildCpaAccount({
    id: "crm_cpa_06_thompson",
    companyName: "Thompson & Flaherty",
    websiteUrl: "https://thompsonflaherty.com",
    geography: "National Remote",
    stateCode: "US",
    decisionMaker: "Tyler Hawkins, CPA — Senior Member",
    greetingName: "Tyler",
    conceptsSummary: "Multi-unit restaurant CPA & QuickBooks Online specialists",
    estRooftops: 15,
    hookLine: "Saw Thompson & Flaherty's focus on multi-unit restaurant CPA work and clean QuickBooks Online COGS workflows."
  }),
  buildCpaAccount({
    id: "crm_cpa_07_harquin",
    companyName: "HarQuin / Boutique Bookkeeping",
    websiteUrl: "https://harquinbookkeeping.com",
    geography: "Florida / National Remote",
    stateCode: "FL",
    decisionMaker: "Lindsey Roberts — Founder & Owner",
    greetingName: "Lindsey",
    conceptsSummary: "Restaurant & 3PD delivery reconciliation specialists",
    estRooftops: 15,
    hookLine: "Love how HarQuin / Boutique Bookkeeping tackles restaurant books and 3PD delivery margin reconciliation head-on."
  }),
  buildCpaAccount({
    id: "crm_cpa_08_kingofkings",
    companyName: "King of Kings Business & Tax Advisory",
    websiteUrl: "https://kingofkingsllc.com",
    geography: "Norcross / Metro Atlanta, GA",
    stateCode: "GA",
    decisionMaker: "Managing Principal",
    greetingName: "King of Kings Advisory Team",
    conceptsSummary: "Atlanta/Gwinnett restaurants & bars, GA sales tax & fractional bookkeeping",
    estRooftops: 10,
    hookLine: "We're practically neighbors operating in Gwinnett/Metro Atlanta and saw your dedicated restaurant & bar tax and bookkeeping focus."
  }),
  buildCpaAccount({
    id: "crm_cpa_09_yeschef",
    companyName: "Yes Chef Advisory",
    websiteUrl: "https://yeschefadvisory.com",
    geography: "National Remote",
    stateCode: "US",
    decisionMaker: "Founder / Principal",
    greetingName: "Yes Chef Advisory Team",
    conceptsSummary: "Independent restaurant Toast + Toast Payroll → QBO specialists",
    estRooftops: 15,
    hookLine: "Toast + QuickBooks Online for independent restaurants is the exact tech stack CashCall was engineered to complement."
  }),
  buildCpaAccount({
    id: "crm_cpa_10_pulse",
    companyName: "Pulse Bookkeeping",
    websiteUrl: "https://pulsebookkeeping.com",
    geography: "National Remote",
    stateCode: "US",
    decisionMaker: "Founder / Principal",
    greetingName: "Pulse Bookkeeping Team",
    conceptsSummary: "Multi-unit Toast-to-QuickBooks Online restaurant specialists",
    estRooftops: 20,
    hookLine: "Saw Pulse Bookkeeping's specialty in multi-unit Toast-to-QuickBooks Online restaurant accounting where cross-store AP consistency is everything."
  }),

  // =========================================================================
  // BATCH 1B — 10 REGIONAL INDEPENDENT MULTI-UNIT RESTAURANT GROUPS (GA/TX/NJ/PA/FL)
  // =========================================================================
  buildGroupAccount({
    id: "crm_grp_11_castellucci",
    batch: "BATCH_1_GROUP",
    segment: "US Multi-Unit Group",
    companyName: "Castellucci Hospitality Group (CHG)",
    websiteUrl: "https://chgrestaurants.com",
    geography: "Atlanta, GA & Nashville, TN",
    stateCode: "GA",
    decisionMaker: "Federico 'Fred' Castellucci III — Founder & CEO",
    greetingName: "Fred",
    conceptsSummary: "The Iberian Pig, Mujõ, Cooks & Soldiers, Double Zero",
    estRooftops: 6,
    localHook: "Fellow Atlanta restaurateur here — huge admirer of what you've built with The Iberian Pig, Cooks & Soldiers, and Mujõ."
  }),
  buildGroupAccount({
    id: "crm_grp_12_unsukay",
    batch: "BATCH_1_GROUP",
    segment: "US Multi-Unit Group",
    companyName: "Unsukay Concepts",
    websiteUrl: "https://unsukay.com",
    geography: "Atlanta / Smyrna, GA",
    stateCode: "GA",
    decisionMaker: "Ryan Turner — Founder",
    greetingName: "Ryan",
    conceptsSummary: "Muss & Turner's, Local Three Kitchen & Bar, MTH Pizza",
    estRooftops: 4,
    localHook: "Fellow Metro Atlanta operator here — huge fan of Muss & Turner's, Local Three, and MTH Pizza."
  }),
  buildGroupAccount({
    id: "crm_grp_13_rohospitality",
    batch: "BATCH_1_GROUP",
    segment: "US Multi-Unit Group",
    companyName: "R.O. Hospitality",
    websiteUrl: "https://rohospitality.com",
    geography: "Roswell / Metro Atlanta, GA",
    stateCode: "GA",
    decisionMaker: "Ryan Pernice — Founder & CEO",
    greetingName: "Ryan",
    conceptsSummary: "Table & Main, Osteria Mattone",
    estRooftops: 3,
    localHook: "Fellow Metro Atlanta restaurateur here — love what you've built in Roswell with Table & Main and Osteria Mattone."
  }),
  buildGroupAccount({
    id: "crm_grp_14_k5hospitality",
    batch: "BATCH_1_GROUP",
    segment: "US Multi-Unit Group",
    companyName: "K5 Hospitality",
    websiteUrl: "https://k5hospitality.com",
    geography: "Atlanta, GA",
    stateCode: "GA",
    decisionMaker: "Partners / Operations Leadership",
    greetingName: "K5 Hospitality Leadership Team",
    conceptsSummary: "5Church Midtown, 5Church Buckhead, Virtue Rooftop, AltaToro",
    estRooftops: 4,
    localHook: "Fellow Atlanta operators here — love the volume you're driving across 5Church Midtown, Buckhead, Virtue Rooftop, and AltaToro."
  }),
  buildGroupAccount({
    id: "crm_grp_15_33restaurants",
    batch: "BATCH_1_GROUP",
    segment: "US Multi-Unit Group",
    companyName: "33 Restaurant Group",
    websiteUrl: "https://33restaurants.com",
    geography: "Plano / Frisco / Dallas, TX",
    stateCode: "TX",
    decisionMaker: "Preston Lancaster — Founder & CEO",
    greetingName: "Preston",
    conceptsSummary: "Union Bear Brewing Co., Taverna Rossa, Suburban Yacht Club, Cadillac Pizza Pub",
    estRooftops: 7,
    localHook: "Neighboring Frisco/North Texas restaurateur here — huge fan of Union Bear, Taverna Rossa, and Suburban Yacht Club."
  }),
  buildGroupAccount({
    id: "crm_grp_16_duro",
    batch: "BATCH_1_GROUP",
    segment: "US Multi-Unit Group",
    companyName: "Duro Hospitality",
    websiteUrl: "https://durohospitality.com",
    geography: "Dallas, TX",
    stateCode: "TX",
    decisionMaker: "Benji Homsey, Chas Martin, J Chastain, Corbin & Ross See — Co-Founders",
    greetingName: "Benji & Chas",
    conceptsSummary: "The Charles, Mister Charles, Sister, El Carlos Elegante, Café Duro",
    estRooftops: 8,
    localHook: "Fellow DFW operator here — massive admirer of what Duro Hospitality has built with The Charles, Mister Charles, and El Carlos Elegante."
  }),
  buildGroupAccount({
    id: "crm_grp_17_greatrestaurantsnj",
    batch: "BATCH_1_GROUP",
    segment: "US Multi-Unit Group",
    companyName: "Great Restaurants NJ",
    websiteUrl: "https://greatrestaurantsnj.com",
    geography: "Central New Jersey",
    stateCode: "NJ",
    decisionMaker: "Robert Kash, Joseph Mosco, Dennis Tafuri — Co-Founders",
    greetingName: "Robert, Joseph & Dennis",
    conceptsSummary: "Metropolitan Café, Nonna's Citi Cucina + ~10 Central NJ venues",
    estRooftops: 10,
    localHook: "Fellow Central NJ restaurateur here (we operate in Iselin) — big respect for Great Restaurants NJ's 10-venue portfolio."
  }),
  buildGroupAccount({
    id: "crm_grp_18_highstreet",
    batch: "BATCH_1_GROUP",
    segment: "US Multi-Unit Group",
    companyName: "High Street Hospitality Group",
    websiteUrl: "https://highsthospitality.com",
    geography: "Philadelphia, PA",
    stateCode: "PA",
    decisionMaker: "Ellen Yin — Founder & Co-Owner",
    greetingName: "Ellen",
    conceptsSummary: "Fork, a.kitchen + bar, High Street, High Street Provisions",
    estRooftops: 5,
    localHook: "Fellow Philly-area operator (Royersford) — congratulations on setting the bar for independent dining with Fork, a.kitchen, and High Street."
  }),
  buildGroupAccount({
    id: "crm_grp_19_defined",
    batch: "BATCH_1_GROUP",
    segment: "US Multi-Unit Group",
    companyName: "Defined Hospitality",
    websiteUrl: "https://definedhospitality.com",
    geography: "Philadelphia, PA",
    stateCode: "PA",
    decisionMaker: "Greg Root, Nick Kennedy, Nathalie Richan — Co-Founders",
    greetingName: "Greg & Nick",
    conceptsSummary: "Suraya, Pizzeria Beddia, R&D, Kalaya, Condesa",
    estRooftops: 5,
    localHook: "Fellow Philly-area restaurateur here — huge fan of Suraya, Pizzeria Beddia, and Kalaya."
  }),
  buildGroupAccount({
    id: "crm_grp_20_tastesprettygood",
    batch: "BATCH_1_GROUP",
    segment: "US Multi-Unit Group",
    companyName: "Tastes Pretty Good Hospitality",
    websiteUrl: "https://tastesprettygood.co",
    geography: "Tampa Bay, FL",
    stateCode: "FL",
    decisionMaker: "Nick Reader (CEO, former Bucs CFO) & Jack Murray III (Chairman)",
    greetingName: "Nick",
    conceptsSummary: "Rocca, Streetlight Taco, Bar Terroir, Oro",
    estRooftops: 5,
    localHook: "Fellow Tampa Bay restaurateur here — big respect for Rocca & Streetlight Taco, and given your CFO background I thought you'd appreciate ±$0.02 GL rigor."
  }),

  // =========================================================================
  // BATCH 2 — 20 INDIAN & SOUTH ASIAN MULTI-UNIT RESTAURANT GROUPS
  // =========================================================================
  buildGroupAccount({
    id: "crm_sa_21_narravula",
    batch: "BATCH_2_SOUTH_ASIAN",
    segment: "Indian / South Asian Multi-Unit",
    companyName: "Narravula Holdings",
    websiteUrl: "https://narravulaholdings.com",
    geography: "Dallas/McKinney, TX & Buford/Atlanta, GA",
    stateCode: "TX",
    decisionMaker: "Managing Partners / Founding Leadership",
    greetingName: "Narravula Holdings Team",
    conceptsSummary: "Swadeshi, Rayalaseema Ruchulu, Vistari Indian Kitchen + Bar, IndiBowl",
    estRooftops: 5,
    localHook: "Fellow Indian restaurant operator running in both Metro Atlanta and Frisco/DFW — seeing your exact Atlanta + Dallas growth with Vistari, Swadeshi & IndiBowl immediately stood out."
  }),
  buildGroupAccount({
    id: "crm_sa_22_naanstop",
    batch: "BATCH_2_SOUTH_ASIAN",
    segment: "Indian / South Asian Multi-Unit",
    companyName: "NaanStop",
    websiteUrl: "https://gonaanstop.com",
    geography: "Atlanta, GA (Downtown, Buckhead, Atlantic Station)",
    stateCode: "GA",
    decisionMaker: "Neal Idnani (CEO) & Samir Idnani (CFO)",
    greetingName: "Neal & Samir",
    conceptsSummary: "Fast-casual Indian across Buckhead, Atlantic Station & Downtown Atlanta",
    estRooftops: 3,
    localHook: "Fellow Metro Atlanta Indian restaurateur here — huge fan of how you've scaled NaanStop across Atlanta."
  }),
  buildGroupAccount({
    id: "crm_sa_23_chaipani",
    batch: "BATCH_2_SOUTH_ASIAN",
    segment: "Indian / South Asian Multi-Unit",
    companyName: "Chai Pani Restaurant Group",
    websiteUrl: "https://chaipanirestaurantgroup.com",
    geography: "Decatur/Atlanta, GA & Asheville, NC",
    stateCode: "GA",
    decisionMaker: "Meherwan Irani (Founder & CEO) & Molly Irani",
    greetingName: "Meherwan & Molly",
    conceptsSummary: "Chai Pani, Botiwalla, Nani's Rotisserie Chicken",
    estRooftops: 5,
    localHook: "Neighboring Metro Atlanta Indian restaurateur here — huge admiration for what you've done for Indian cuisine with Chai Pani and Botiwalla."
  }),
  buildGroupAccount({
    id: "crm_sa_24_tarka",
    batch: "BATCH_2_SOUTH_ASIAN",
    segment: "Indian / South Asian Multi-Unit",
    companyName: "Tarka Indian Kitchen",
    websiteUrl: "https://tarkaindiankitchen.com",
    geography: "Austin, Houston & San Antonio, TX",
    stateCode: "TX",
    decisionMaker: "Tinku Saini — Co-Founder & CEO",
    greetingName: "Tinku",
    conceptsSummary: "~10+ Texas Indian fast-casual kitchens across Austin, Houston & San Antonio",
    estRooftops: 10,
    localHook: "Fellow Texas Indian restaurant operator here — big respect for how cleanly you've scaled Tarka Indian Kitchen across Austin, Houston, and San Antonio."
  }),
  buildGroupAccount({
    id: "crm_sa_25_tiffin",
    batch: "BATCH_2_SOUTH_ASIAN",
    segment: "Indian / South Asian Multi-Unit",
    companyName: "Tiffin Indian Cuisine / Narula Group",
    websiteUrl: "https://tiffin.com",
    geography: "Philadelphia, PA & South Jersey",
    stateCode: "PA",
    decisionMaker: "Munish Narula — Founder, President & CEO",
    greetingName: "Munish",
    conceptsSummary: "10+ Greater Philadelphia & South Jersey Indian kitchens",
    estRooftops: 10,
    localHook: "Neighboring Philly/NJ Indian restaurateur (Royersford PA & Iselin NJ) — huge respect for how you built Tiffin into a 10+ location powerhouse."
  }),
  buildGroupAccount({
    id: "crm_sa_26_mehtani",
    batch: "BATCH_2_SOUTH_ASIAN",
    segment: "Indian / South Asian Multi-Unit",
    companyName: "Mehtani Restaurant Group (MRG)",
    websiteUrl: "https://mehtanirestaurantgroup.com",
    geography: "Edison / Central NJ & NY",
    stateCode: "NJ",
    decisionMaker: "Shaun Mehtani · Satish & Sneh Mehtani",
    greetingName: "Shaun",
    conceptsSummary: "Moghul, Moghul Express, Ming & Central NJ catering",
    estRooftops: 5,
    localHook: "We're practically neighbors right down the road in Iselin — huge respect for the legacy your family built on Oak Tree Road with Moghul and MRG."
  }),
  buildGroupAccount({
    id: "crm_sa_27_bawarchi",
    batch: "BATCH_2_SOUTH_ASIAN",
    segment: "Indian / South Asian Franchise Network",
    companyName: "Bawarchi Biryanis Group",
    websiteUrl: "https://bawarchirestaurants.com",
    geography: "TX, NJ, PA, FL, GA & Nationwide",
    stateCode: "TX",
    decisionMaker: "Corporate Leadership & Multi-Unit Regional Franchisees",
    greetingName: "Bawarchi Group Leadership Team",
    conceptsSummary: "50+ US locations across TX, NJ, PA, FL, GA & nationwide",
    estRooftops: 50,
    localHook: "Fellow 35+ unit Indian restaurant operator across GA, TX, NJ, PA, and FL — huge respect for Bawarchi's 50+ US rooftop footprint."
  }),
  buildGroupAccount({
    id: "crm_sa_28_honest",
    batch: "BATCH_2_SOUTH_ASIAN",
    segment: "Indian / South Asian Franchise Network",
    companyName: "Honest Restaurants USA",
    websiteUrl: "https://honestrestaurantsusa.com",
    geography: "NJ (Edison/Jersey City), PA, FL, TX, GA",
    stateCode: "NJ",
    decisionMaker: "US Corporate & Northeast Franchise Leadership (Parth Patel & partners)",
    greetingName: "Parth & Honest USA Team",
    conceptsSummary: "~40 US vegetarian Indian street food locations",
    estRooftops: 40,
    localHook: "Fellow 35+ unit Indian operator across NJ, PA, GA, TX, and FL — huge admiration for Honest's rapid growth to ~40 US stores."
  }),
  buildGroupAccount({
    id: "crm_sa_29_paradise",
    batch: "BATCH_2_SOUTH_ASIAN",
    segment: "Indian / South Asian Franchise Network",
    companyName: "Paradise Biryani Pointe",
    websiteUrl: "https://paradisebiryanipointe.com",
    geography: "NJ, PA, TX, GA, OH, NY",
    stateCode: "NJ",
    decisionMaker: "Narsing Raj Gowlikar — Founder & President",
    greetingName: "Raj",
    conceptsSummary: "Multi-state US biryani chain founded in New Jersey",
    estRooftops: 15,
    localHook: "Fellow NJ/PA/GA/TX Indian restaurant operator — long respected what you built establishing Paradise Biryani Pointe nationwide from New Jersey."
  }),
  buildGroupAccount({
    id: "crm_sa_30_biryanipot",
    batch: "BATCH_2_SOUTH_ASIAN",
    segment: "Indian / South Asian Multi-Unit",
    companyName: "Biryani Pot",
    websiteUrl: "https://biryanipotusa.com",
    geography: "TX, NJ, GA & Expansion Markets",
    stateCode: "TX",
    decisionMaker: "Sridhar Kanchanakuntla — Founder",
    greetingName: "Sridhar",
    conceptsSummary: "Multi-state biryani & South Indian dining group",
    estRooftops: 6,
    localHook: "Fellow multi-state Indian restaurateur across TX, NJ, and GA — great to see Biryani Pot's multi-state growth."
  }),
  buildGroupAccount({
    id: "crm_sa_31_rasa",
    batch: "BATCH_2_SOUTH_ASIAN",
    segment: "Indian / South Asian Multi-Unit",
    companyName: "RASA",
    websiteUrl: "https://rasa.co",
    geography: "Washington, D.C. / DMV",
    stateCode: "DC",
    decisionMaker: "Sahil Rahman & Rahul Vinod — Co-Founders",
    greetingName: "Sahil & Rahul",
    conceptsSummary: "Modern fast-casual Indian across the DMV",
    estRooftops: 5,
    localHook: "Fellow East Coast Indian restaurateur — huge fan of how cleanly you two have modernized Indian fast-casual with RASA."
  }),
  buildGroupAccount({
    id: "crm_sa_32_knightsbridge",
    batch: "BATCH_2_SOUTH_ASIAN",
    segment: "Indian / South Asian Multi-Unit",
    companyName: "Knightsbridge Restaurant Group",
    websiteUrl: "https://knightsbridgerestaurantgroup.com",
    geography: "Washington, D.C.",
    stateCode: "DC",
    decisionMaker: "Ashok Bajaj — Founder & CEO",
    greetingName: "Ashok",
    conceptsSummary: "Rasika, Rasika West End, The Bombay Club, Bindaas, Sababa, Annabelle",
    estRooftops: 9,
    localHook: "Fellow multi-unit hospitality operator — deep admiration for Rasika, The Bombay Club, Bindaas, and the Knightsbridge portfolio."
  }),
  buildGroupAccount({
    id: "crm_sa_33_karma",
    batch: "BATCH_2_SOUTH_ASIAN",
    segment: "Indian / South Asian Multi-Unit",
    companyName: "Karma Food Group",
    websiteUrl: "https://karmamodernindian.com",
    geography: "Washington, D.C. & Florida",
    stateCode: "FL",
    decisionMaker: "Sachin Mahajan — Founder",
    greetingName: "Sachin",
    conceptsSummary: "Karma Modern Indian (D.C. & Florida)",
    estRooftops: 4,
    localHook: "Fellow FL & East Coast Indian restaurateur — great to see Karma Modern Indian expanding across D.C. and Florida."
  }),
  buildGroupAccount({
    id: "crm_sa_34_curryupnow",
    batch: "BATCH_2_SOUTH_ASIAN",
    segment: "Indian / South Asian Franchise Network",
    companyName: "Curry Up Now",
    websiteUrl: "https://curryupnow.com",
    geography: "CA, TX, GA, NJ, UT (National)",
    stateCode: "CA",
    decisionMaker: "Akash Kapoor (Co-Founder & CEO) · Amir Hosseini (SVP Ops)",
    greetingName: "Akash",
    conceptsSummary: "15–20+ US fast-casual Indian street food locations",
    estRooftops: 18,
    localHook: "Fellow 35+ unit Indian operator across GA, TX, NJ, PA, and FL — huge admiration for how you scaled Curry Up Now nationwide."
  }),
  buildGroupAccount({
    id: "crm_sa_35_unapologetic",
    batch: "BATCH_2_SOUTH_ASIAN",
    segment: "Indian / South Asian Multi-Unit",
    companyName: "Unapologetic Foods",
    websiteUrl: "https://unapologeticfoods.com",
    geography: "New York, NY",
    stateCode: "NY",
    decisionMaker: "Roni Mazumdar (Founder & CEO) & Chef Chintan Pandya",
    greetingName: "Roni",
    conceptsSummary: "Semma, Dhamaka, Adda, Masalawala & Sons, Rowdy Rooster, Naks",
    estRooftops: 7,
    localHook: "Fellow East Coast Indian restaurateur right across the river in NJ/PA — massive respect for Semma, Dhamaka, Adda, and Rowdy Rooster."
  }),
  buildGroupAccount({
    id: "crm_sa_36_indikitch",
    batch: "BATCH_2_SOUTH_ASIAN",
    segment: "Indian / South Asian Multi-Unit",
    companyName: "Indikitch (Deep Foods)",
    websiteUrl: "https://indikitch.com",
    geography: "NYC & Union, NJ",
    stateCode: "NJ",
    decisionMaker: "Deepak Amin — President & CEO (Deep Foods / Indikitch)",
    greetingName: "Deepak",
    conceptsSummary: "Fast-casual Indian backed by NJ-headquartered Deep Foods",
    estRooftops: 4,
    localHook: "Neighboring New Jersey Indian restaurant operator (Iselin NJ) — huge respect for Deep Foods and Indikitch."
  }),
  buildGroupAccount({
    id: "crm_sa_37_rivaaz",
    batch: "BATCH_2_SOUTH_ASIAN",
    segment: "Indian / South Asian Multi-Unit",
    companyName: "Rivaaz Hospitality / Alora",
    websiteUrl: "https://eatatpippal.com",
    geography: "Bay Area & Los Angeles, CA",
    stateCode: "CA",
    decisionMaker: "Anu Bhambri (Founder & CEO) & Taresh Anand (Co-Founder & COO)",
    greetingName: "Anu & Taresh",
    conceptsSummary: "ROOH (SF/Palo Alto/Santa Monica), Pippal, Fitoor, Alora",
    estRooftops: 6,
    localHook: "Fellow 35+ unit Indian restaurateur — huge admiration for ROOH, Pippal, Fitoor, and Alora across California."
  }),
  buildGroupAccount({
    id: "crm_sa_38_chaatbhavan",
    batch: "BATCH_2_SOUTH_ASIAN",
    segment: "Indian / South Asian Multi-Unit",
    companyName: "Chaat Bhavan",
    websiteUrl: "https://chaatbhavan.com",
    geography: "Bay Area, CA (Fremont, Sunnyvale, Dublin, Mountain View)",
    stateCode: "CA",
    decisionMaker: "Gudawar 'Gary' Singh — Founder & CEO",
    greetingName: "Gary",
    conceptsSummary: "High-volume Bay Area vegetarian Indian chain",
    estRooftops: 4,
    localHook: "Fellow 35+ unit Indian restaurant operator — big respect for scaling Chaat Bhavan into a Bay Area institution."
  }),
  buildGroupAccount({
    id: "crm_sa_39_calindia",
    batch: "BATCH_2_SOUTH_ASIAN",
    segment: "Indian / South Asian Multi-Unit",
    companyName: "The Cal-India Collective",
    websiteUrl: "https://calindiacollective.com",
    geography: "San Francisco & Palo Alto, CA",
    stateCode: "CA",
    decisionMaker: "Ayesha Thapar (Founder) & Chef Srijith Gopinathan",
    greetingName: "Ayesha",
    conceptsSummary: "Ettan, Copra, Eylan",
    estRooftops: 3,
    localHook: "Fellow Indian hospitality operator — huge admiration for what you and Chef Srijith have built with Ettan, Copra, and Eylan."
  }),
  buildGroupAccount({
    id: "crm_sa_40_indienne",
    batch: "BATCH_2_SOUTH_ASIAN",
    segment: "Indian / South Asian Multi-Unit",
    companyName: "Indienne / Sujan Sarkar Concepts",
    websiteUrl: "https://indiennechicago.com",
    geography: "Chicago, IL & New York, NY",
    stateCode: "IL",
    decisionMaker: "Sujan Sarkar — Founder & Chef-Owner",
    greetingName: "Sujan",
    conceptsSummary: "Indienne (Michelin-starred), Sifr, Swadesi, Nadu + NYC expansion",
    estRooftops: 5,
    localHook: "Fellow 35+ unit Indian restaurant operator — huge congratulations on the Michelin star at Indienne and your expansion across Chicago and NYC."
  })
];

/**
 * Verified publicly listed business contact emails & contact-form URLs for Top 20 targets.
 * Zero guessed or invented personal addresses.
 */
export const VERIFIED_PUBLIC_CONTACTS: Record<
  string,
  { readonly publicEmail?: string; readonly contactPageUrl: string }
> = {
  crm_cpa_01_patrick: { contactPageUrl: "https://patrickaccounting.com/" },
  crm_cpa_02_overeasy: { contactPageUrl: "https://overeasyoffice.com/" },
  crm_cpa_03_windham: { publicEmail: "info@windhambrannon.com", contactPageUrl: "https://windhambrannon.com/" },
  crm_cpa_04_cjgroup: { publicEmail: "contact@thecjgroup.com", contactPageUrl: "https://www.thecjgroup.com/" },
  crm_cpa_05_shanley: { publicEmail: "info@shanleybusinessadvisors.com", contactPageUrl: "https://www.shanleybusinessadvisors.com/" },
  crm_cpa_06_thompson: { publicEmail: "info@thompsonflaherty.com", contactPageUrl: "https://thompsonflaherty.com/contact" },
  crm_cpa_07_harquin: { contactPageUrl: "https://harquinbookkeeping.com/work-with-us" },
  crm_cpa_08_kingofkings: { contactPageUrl: "https://kingofkingsllc.com/contact-us" },
  crm_cpa_09_yeschef: { contactPageUrl: "https://yeschefadvisory.com/" },
  crm_cpa_10_pulse: { publicEmail: "team@pulsebookkeeping.com", contactPageUrl: "https://www.pulsebookkeeping.com/contact" },
  crm_grp_11_castellucci: { contactPageUrl: "https://chgrestaurants.com/contact" },
  crm_grp_15_33restaurants: { publicEmail: "info@33restaurants.com", contactPageUrl: "https://33restaurants.com/contact-us" },
  crm_grp_17_greatrestaurantsnj: { publicEmail: "rob@metrocafenj.com", contactPageUrl: "https://greatrestaurantsnj.com/contact/" },
  crm_grp_18_highstreet: { contactPageUrl: "https://highsthospitality.com/" },
  crm_grp_20_tastesprettygood: { contactPageUrl: "https://tastesprettygood.co/contact-us" },
  crm_sa_22_naanstop: { publicEmail: "info@gonaanstop.com", contactPageUrl: "https://gonaanstop.com" },
  crm_sa_23_chaipani: { publicEmail: "info@chaipani.com", contactPageUrl: "https://www.chaipani.com/contact" },
  crm_sa_24_tarka: { contactPageUrl: "https://tarkaindiankitchen.com" },
  crm_sa_25_tiffin: { publicEmail: "catering@tiffin.com", contactPageUrl: "https://www.tiffin.com" },
  crm_sa_27_bawarchi: { publicEmail: "franchise@bawarchirestaurants.com", contactPageUrl: "https://www.bawarchirestaurants.com" }
};
