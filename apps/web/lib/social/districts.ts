// Published aggregates only. ABS Census 2021 (2021 LGA geography), CC BY 4.0.
// G18 totals from saved ABS response of 28 Nov 2026 UTC. QuickStats and
// TfNSW station directory checked 22 Dec 2026. See social-public-evidence.md.
export const g18 = "https://data.api.abs.gov.au/rest/data/ABS,C21_G18_LGA,1.0.0/3._T.1.16700+14500+14000+18250+11520+14170+17200+10750+16260+11570.LGA2021.1?startPeriod=2021&endPeriod=2021&detail=full&format=csvfilewithlabels";
export const vacancies = "https://www.jobsandskills.gov.au/sites/default/files/2026-12/vacancy_report_-_november_2026_-_jobs_and_skills_australia.docx";
export const districts = [
  {"id":"16700","name":"Ryde","region":"Northern","station":"West Ryde","stop":"10101201","need":6086,"unpaid":10908,"commuters":4337,"noCar":6111,"partTime":18269,"unemployed":3495,"rented":20370,"pressure":7245,"rent":460},
  {"id":"14500","name":"Ku-ring-gai","region":"Northern","station":"Gordon","stop":"10101121","need":4834,"unpaid":12095,"commuters":2215,"noCar":1806,"partTime":18373,"unemployed":2572,"rented":8275,"pressure":2913,"rent":630},
  {"id":"14000","name":"Hornsby","region":"Northern","station":"Hornsby","stop":"207720","need":7020,"unpaid":13968,"commuters":3899,"noCar":3448,"partTime":22812,"unemployed":3210,"rented":11947,"pressure":4000,"rent":495},
  {"id":"18250","name":"Willoughby","region":"Northern","station":"Chatswood","stop":"206710","need":2957,"unpaid":6292,"commuters":2413,"noCar":3840,"partTime":10618,"unemployed":1731,"rented":10610,"pressure":3619,"rent":571},
  {"id":"11520","name":"Canada Bay","region":"Inner","station":"Rhodes","stop":"10101203","need":3863,"unpaid":8359,"commuters":2836,"noCar":3547,"partTime":12958,"unemployed":1965,"rented":13062,"pressure":4146,"rent":560},
  {"id":"14170","name":"Inner West","region":"Inner","station":"Ashfield","stop":"213110","need":8828,"unpaid":16041,"commuters":7205,"noCar":12955,"partTime":27039,"unemployed":4623,"rented":32485,"pressure":9917,"rent":500},
  {"id":"17200","name":"Sydney","region":"Inner","station":"Central","stop":"200060","need":5812,"unpaid":12719,"commuters":12020,"noCar":37727,"partTime":31499,"unemployed":7468,"rented":62678,"pressure":20697,"rent":550},
  {"id":"10750","name":"Blacktown","region":"Western","station":"Blacktown","stop":"214810","need":21032,"unpaid":30244,"commuters":10020,"noCar":8045,"partTime":46306,"unemployed":10816,"rented":41592,"pressure":12953,"rent":400},
  {"id":"16260","name":"Parramatta","region":"Western","station":"Parramatta","stop":"215020","need":10535,"unpaid":19163,"commuters":8837,"noCar":10829,"partTime":33328,"unemployed":7470,"rented":42206,"pressure":13115,"rent":450},
  {"id":"11570","name":"Canterbury-Bankstown","region":"Western","station":"Bankstown","stop":"220010","need":25076,"unpaid":32820,"commuters":8217,"noCar":13355,"partTime":39684,"unemployed":10348,"rented":44598,"pressure":19071,"rent":400},
];
export type District = typeof districts[number];
export function district(id:string) {
  return districts.find(area=>area.id===id);
}

export const metrics = {
  Care:["need","unpaid"],
  Transport:["noCar","commuters"],
  Employment:["unemployed","partTime"],
  Housing:["pressure","rented","rent"],
} as const;
export type Sector = keyof typeof metrics;
export const descriptions = {
  need:"People needing core activity assistance",
  unpaid:"People providing unpaid help with disability, illness or age",
  noCar:"Dwellings with no registered motor vehicle",
  commuters:"People using public transport to work on Census day",
  unemployed:"Unemployed residents",
  partTime:"Residents working part-time",
  pressure:"Renters paying over 30% of household income",
  rented:"Rented dwellings",
  rent:"Median rent (A$ per week)",
};
