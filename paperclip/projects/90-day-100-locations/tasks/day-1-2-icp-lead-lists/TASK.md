---
schema: agentcompanies/v1
id: task_d1_2_icp
owner: sales-sdr
collaborator: cmo
deadline: "Day 2 · 6:00 PM ET"
status: DONE
metric_moved: "Qualified Demo Pool (2,000 Independent Owners across 8 States)"
---

# Day 1–2 Deliverable: 2,000-Owner ICP Sourcing Spec & Scoring Rubric

## Definition of Done
Executable filter criteria, state-by-state target quotas (1,000 independent restaurants + 1,000 independent/limited-service 20–150 key motels/hotels across PA, NJ, NY, TX, FL, CA, IL, GA), owner-verification rules, TCPA-safe mobile/WhatsApp opt-in workflow, and importable CSV header ready for list pull immediately upon Board approval of `$49` enrichment credits (`apr_enrichment_budget_49`).

---

## 1. Exact State Quota Split (2,000 Total Targets)
| State | Primary Metros / Corridors | Restaurants Target | Motels/Hotels (20–150 Keys) Target | Total |
|---|---|---|---|---|
| **NJ** | Edison, Iselin, Jersey City, Cherry Hill, Route 1/9, Parsippany | 150 | 125 | 275 |
| **PA** | Philadelphia, King of Prussia, Harrisburg, Lehigh Valley, I-76/I-81 | 125 | 125 | 250 |
| **NY** | Queens, Hicksville/Long Island, Albany, Syracuse, Buffalo, I-90 | 125 | 100 | 225 |
| **TX** | Dallas/Frisco/Irving, Houston/Sugar Land, Austin, San Antonio, I-35 | 150 | 175 | 325 |
| **FL** | Orlando/Kissimmee, Tampa, Jacksonville, Miami/Fort Lauderdale, I-95/I-75 | 125 | 150 | 275 |
| **CA** | Artesia/Cerritos, Fremont/Sunnyvale, Sacramento, Fresno, I-5/US-101 | 125 | 125 | 250 |
| **IL** | Devon Ave/Schaumburg/Naperville, Aurora, Rockford, I-55/I-80 | 100 | 75 | 175 |
| **GA** | Atlanta/Duluth/Alpharetta/Lawrenceville, Macon, Savannah, I-75/I-85 | 100 | 125 | 225 |
| **TOTAL** | **8 Target States** | **1,000** | **1,000** | **2,000** |

---

## 2. Restaurant ICP Filter Queries (1,000 Targets — Owner-Operators Only)
- **NAICS:** `722511` (Full-Service Restaurants), `722513` (Limited-Service / Quick-Serve — exclude national corporate QSR franchises).
- **Primary Concept Filters (Google Maps / Outscraper / Apollo / State Health Dept Licenses):**
  - `"Indian restaurant"`, `"South Indian"`, `"Biryani"`, `"Pakistani grill"` (high WhatsApp adoption + heavy Sysco/Restaurant Depot/halal protein volatility)
  - `"Mexican restaurant"`, `"Taqueria"`, `"Tex-Mex"` (family-owned 1–6 units, high 3PD volume)
  - `"Chinese restaurant"`, `"Thai kitchen"`, `"Asian bistro"` (high cooking oil / protein / takeout app fees)
  - `"Pizzeria"`, `"Italian restaurant"`, `"Family diner"`, `"Pancake house"` (cheese/wing/egg cost spikes + breakfast/dinner labor drift)
- **Strict Inclusion Criteria:**
  - `1 to 12` locations (exclude chains >25 stores, exclude food trucks)
  - Active DoorDash / Uber Eats / Grubhub listing (proves immediate 3PD fee-leak pain)
  - Google rating `3.8–4.8` with `150+` reviews (proves steady daily sales volume `>$1,800/day`)
  - Owner/Partner/GM identifiable via state LLC filing, liquor license, or Apollo (`Title: Owner, Managing Partner, President, Proprietor`)

## 3. Motel & Hotel ICP Filter Queries (1,000 Targets — 20 to 150 Keys)
- **NAICS:** `721110` (Hotels & Motels, excluding Casino Hotels).
- **Target Property Profile:**
  - `20 to 150` guest rooms (sweet spot: `40–100` keys where owner checks night audit personally)
  - Independent motels/inns + family-owned flagged limited-service properties (Choice / Econo Lodge / Quality Inn / Comfort Inn / Wyndham / Super 8 / Days Inn / Red Roof / Best Western / Motel 6 franchisees)
  - Listed on **Booking.com AND Expedia** (proves active OTA commission creep + uncharged virtual credit card leakage)
- **Primary Sourcing Channels:**
  1. **State Lodging / Hotel-Motel Tax Registries** (TX Comptroller Hotel Occupancy Tax quarterly CSV is public & free — gives exact property name, owner LLC, room count, and monthly taxable room revenue!).
  2. **FL DBPR Lodging Public CSV** (free download — lists exact unit/room count & licensee owner name/address for every motel in Florida!).
  3. **GA, PA, NJ, NY, CA, IL Google Maps + State Secretary of State LLC cross-match** filtered to `20–150` rooms + `Owner / Managing Member`.
  4. **AAHOA Regional Directory & Trade-Show Attendee Lists** (prioritize owners operating 1–8 properties).

---

## 4. ICP Priority Score (0–100) & TCPA-Safe WhatsApp Capture
- `+30 pts`: Multi-unit family owner (`2–10` stores or `2–6` motels)
- `+25 pts`: Active DoorDash/Uber Eats (Restaurant) OR Expedia/Booking.com (Motel)
- `+20 pts`: Verified direct owner email (`<2%` bounce verified) + business phone
- `+15 pts`: Publicly listed WhatsApp / SMS business contact OR active community/AAHOA presence
- `+10 pts`: Known Toast / Square / Clover / Cloudbeds / Choice / Wyndham stack
- **Compliance Rule (Zero Cold WhatsApp Blasts):** First contact goes via **Cold Email** or **Phone Call** (or in-person/QR). Only once the owner replies `"SAMPLE"` / `"YES"` or submits their mobile on `cashcall.io/audit-free` or `cashcall.io/signup` does CashCall deliver the WhatsApp sample brief.

## 5. Standard CSV Import Schema (`cashcall_icp_import_v1.csv`)
```csv
vertical,business_name,owner_first_name,owner_last_name,email,email_verified,business_phone,whatsapp_opt_in,city,state,units_or_keys,cuisine_or_flag,pos_or_pms_detected,ota_or_3pd_active,icp_score,source_url
```
