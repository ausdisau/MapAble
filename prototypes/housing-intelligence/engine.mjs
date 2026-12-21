export const profile = {
  "suburbs": [
    "Macquarie Park",
    "West Ryde",
    "Concord"
  ],
  "maxRent": 500,
  "moveBy": "2027-01-15",
  "doorMm": 900,
  "maxTransportMinutes": 15,
  "requiredCoverage": 0.85
};
export const fixtures = [
  {
    "id": "SYN-01",
    "suburb": "West Ryde",
    "rent": 480,
    "available": "2027-01-08",
    "stepFree": true,
    "doorMm": 920,
    "bathroom": true,
    "transportMinutes": 9,
    "workerCoverage": 0.91
  },
  {
    "id": "SYN-02",
    "suburb": "Macquarie Park",
    "rent": 490,
    "available": "2027-01-10",
    "stepFree": true,
    "doorMm": null,
    "bathroom": null,
    "transportMinutes": 5,
    "workerCoverage": null
  },
  {
    "id": "SYN-03",
    "suburb": "Concord",
    "rent": 530,
    "available": "2027-01-05",
    "stepFree": true,
    "doorMm": 940,
    "bathroom": true,
    "transportMinutes": 12,
    "workerCoverage": 0.9
  },
  {
    "id": "SYN-04",
    "suburb": "West Ryde",
    "rent": 460,
    "available": "2027-01-11",
    "stepFree": false,
    "doorMm": 850,
    "bathroom": true,
    "transportMinutes": 7,
    "workerCoverage": 0.96
  },
  {
    "id": "SYN-05",
    "suburb": "Concord",
    "rent": 470,
    "available": "2027-01-20",
    "stepFree": true,
    "doorMm": 920,
    "bathroom": true,
    "transportMinutes": 22,
    "workerCoverage": 0.65
  }
];
export function assess(property, profile) {
 const gates=[], unknown=[], reasons=[];
 if (!profile.suburbs.includes(property.suburb)) gates.push("Outside selected suburbs");
 if (!Number.isFinite(property.rent)) unknown.push("Rent");
 else if(property.rent>profile.maxRent) gates.push("Above rent ceiling");
 if (!property.available) unknown.push("Availability");
 else if(property.available>profile.moveBy) gates.push("Available too late");
 for(const [field,label,min] of [["stepFree","Step-free entry",true],["doorMm","Clear door width",profile.doorMm],["bathroom","Accessible bathroom",true]]) {
   if(property[field]===null||property[field]===undefined) unknown.push(label);
   else if(typeof min==="boolean"?property[field]!==min:property[field]<min) gates.push(label);
 }
 if(property.transportMinutes==null) unknown.push("Accessible transport route");
 else if(property.transportMinutes>profile.maxTransportMinutes) reasons.push("Transport exceeds preference");
 else reasons.push("Transport within preference (synthetic)");
 if(property.workerCoverage==null) unknown.push("Support worker coverage");
 else if(property.workerCoverage<profile.requiredCoverage) reasons.push("Support worker coverage below target");
 else reasons.push("Support worker coverage meets target (synthetic)");
 const status=gates.length?"excluded":unknown.length?"needs_verification":"candidate";
 return {id:property.id,status,gates,unknown,reasons,synthetic:true,certification:"not assessed",workerCoverage:property.workerCoverage};
}
