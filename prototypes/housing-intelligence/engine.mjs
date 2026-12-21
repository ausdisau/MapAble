export const profile = {
  "suburbs": [
    "Demo North",
    "Demo East",
    "Demo South"
  ],
  "maxRent": 800,
  "moveBy": "2035-06-30",
  "doorMm": 950,
  "maxTransportMinutes": 20,
  "requiredCoverage": 0.75
};
export const fixtures = [
  {
    "id": "SYN-01",
    "suburb": "Demo North",
    "rent": 700,
    "available": "2035-06-03",
    "stepFree": true,
    "doorMm": 1000,
    "bathroom": true,
    "transportMinutes": 10,
    "workerCoverage": 0.9
  },
  {
    "id": "SYN-02",
    "suburb": "Demo East",
    "rent": 740,
    "available": "2035-06-05",
    "stepFree": true,
    "doorMm": null,
    "bathroom": null,
    "transportMinutes": 8,
    "workerCoverage": null
  },
  {
    "id": "SYN-03",
    "suburb": "Demo South",
    "rent": 900,
    "available": "2035-06-08",
    "stepFree": true,
    "doorMm": 1000,
    "bathroom": true,
    "transportMinutes": 10,
    "workerCoverage": 0.9
  },
  {
    "id": "SYN-04",
    "suburb": "Demo North",
    "rent": 600,
    "available": "2035-06-09",
    "stepFree": false,
    "doorMm": 800,
    "bathroom": true,
    "transportMinutes": 5,
    "workerCoverage": 0.9
  },
  {
    "id": "SYN-05",
    "suburb": "Demo South",
    "rent": 650,
    "available": "2035-07-20",
    "stepFree": true,
    "doorMm": 1000,
    "bathroom": true,
    "transportMinutes": 30,
    "workerCoverage": 0.5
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
