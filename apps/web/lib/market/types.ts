type N = number | null;
export type RecordRow = readonly [
  code: string, name: string, population2025: number, censusCode: string | null,
  participants: N | "<11", district: string | null, providers: N, employers: N,
  healthEmployers: N, approvals: N, publicHospitals: number, changingPlaces: number,
  transportHa: number, medicalHa: number, stops: N, boardingYes: N, boardingNo: N, boardingUnknown: N,
  need: N, population2021: N, noVehicle: N, dwellings: N, renters: N, tenureTotal: N,
  unemployed: N, labourForce: N, unpaid: N, commuters: N
];
export type Outline = readonly [code: string, x: number, y: number, path: string];
export type Accommodation = readonly [state:string, region:string, using:N, eligible:N, enrolled:N];
