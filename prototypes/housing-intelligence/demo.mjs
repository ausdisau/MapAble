import {fixtures,profile,assess} from './engine.mjs';
console.log(JSON.stringify({mode:'synthetic',profile,results:fixtures.map(p=>({...p,assessment:assess(p,profile)}))},null,2));