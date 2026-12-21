// Fictional plan and member. No insurer account or health data is required.
const member = { name: 'Layla Haddad', id: 'CVH-4829-1036', plan: 'Cove Gold PPO', group: 'CG-2048', year: 2026, city: 'Bayview, CA' };
const spending = {
  2026: [[750, 1500], [1280, 4000]],
  2025: [[1150, 1500], [2490, 4000]]
};
const metrics = [
  ['Deductible', 'For some services, you pay the cost of care until you reach this amount. Your plan then starts sharing those costs. Visits with a fixed copay can be covered before you meet your deductible.'],
  ['Out-of-pocket max', 'This is the most you pay for covered in-network services in a plan year. It includes eligible copays, coinsurance and deductible payments. After you reach it, this plan pays the full cost of eligible in-network care for the rest of the year.']
];
const benefits = [
  ['Stethoscope', 'Primary care', '$20 copay', '40% after deductible', 'Office visits with a primary care provider. For in-network visits, the copay applies before and after your deductible.'],
  ['HeartPulse', 'Specialist visits', '$40 copay', '40% after deductible', 'Includes visits to specialists such as dermatologists and cardiologists. This sample plan requires no referral. Tests are billed separately.'],
  ['Cross', 'Urgent care', '$50 copay', '40% after deductible', 'Covers walk-in visits at urgent care centers. Additional lab tests and imaging have separate benefits.'],
  ['FlaskConical', 'Lab tests', '20% coinsurance', '40% after deductible', 'Includes routine diagnostic blood work and other lab tests ordered by a provider. In-network lab tests have 20% coinsurance even before you meet your deductible.'],
  ['Pill', 'Prescriptions', 'From $10', 'Not covered', 'Copays are per 30-day supply from a network pharmacy. The demo covers generic, preferred brand and non-preferred brand prescriptions.'],
  ['Hospital', 'Hospital care', '20% after deductible', '40% after deductible', 'Includes covered overnight stays, inpatient services and surgery. Planned admissions require prior approval on this sample plan.'],
  ['ShieldCheck', 'Preventive care', '$0', '40% after deductible', 'Includes an annual wellness visit and eligible routine screenings. Additional diagnostic services may have separate costs.']
];
// Organization, practice or clinician, benefit index, distance from the demo location, sample address
const providers = [
  ['Bayside Medical Center', 'Family medicine · Dr. Maya Patel', 0, 0.6, '18 Seaside Avenue'],
  ['Harbor Pharmacy', 'Retail pharmacy', 4, 0.8, '62 Ocean Lane'],
  ['Summit Diagnostics', 'Laboratory services', 3, 1.2, '14 Bluff Street'],
  ['Westbrook Urgent Care', 'Walk-in clinic', 2, 1.4, '7 Westbrook Road'],
  ['North Shore Dermatology', 'Dermatology · Dr. Ava Liu', 1, 1.6, '85 Shore Drive'],
  ['Seaside Family Practice', 'Family medicine · Dr. Noah Ellis', 0, 2.3, '102 Cove Place'],
  ['Evergreen Pharmacy', 'Retail pharmacy', 4, 2.6, '44 Pine Street'],
  ['Cedar Heart Center', 'Cardiology · Dr. James Reid', 1, 3.1, '17 Cedar Avenue'],
  ['Bayview Community Hospital', 'Inpatient services', 5, 3.4, '90 West Bay Drive'],
  ['Clearwater Labs', 'Laboratory services', 3, 4.2, '225 Clearwater Way']
];
// The amount each processed claim applied to the deductible is recorded separately.
const initialClaims = [
  ['10328',0,'2026-12-16',185,20,0,'Office visit'],
  ['10294',1,'2026-12-12',48.50,null,0,'Prescription'],
  ['10215',2,'2026-11-28',240,48,0,'Lab tests'],
  ['10143',4,'2026-10-20',325,40,0,'Specialist visit'],
  ['10102',3,'2026-09-13',280,50,0,'Urgent care'],
  ['10081',9,'2026-08-19',1860,372,0,'Lab tests'],
  ['10034',8,'2026-03-05',750,750,750,'Hospital care']
].map(([id, provider, date, amount, share, deductible, service]) => ({id, provider, date, amount, share, deductible, service}));
const pharmacyTiers = [['Generic','$10'],['Preferred brand','$30'],['Non-preferred brand','$60']];
const faq = [
  ['How do I use my ID card?', 'Open the card to see your member ID and plan details. You can copy the ID or save the sample card as an image. This beta card is for demonstration only.', 'id', 'View ID card'],
  ['Where can I see what’s covered?', 'Coverage lists sample copays and coinsurance for each service. Switch between in-network and out-of-network benefits to compare costs.', 'coverage', 'View coverage'],
  ['How can I check a claim?', 'In Claims, select a visit or a prescription to see its status and cost breakdown. New demo claims appear as “In review”.', 'claims', 'View claims'],
  ['How do I find a network pharmacy?', 'Open Pharmacy to compare sample prescription copays and see nearby network pharmacies for the demo area.', 'pharmacy', 'Open pharmacy'],
  ['Can I use my own insurance?', 'This beta uses a fictional member, plan, and directory. It does not connect to an insurance company or send claims for payment. Use sample information only.', 'about', 'About this beta']
];
