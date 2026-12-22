import {evidence} from '../web/lib/connectome-evidence.mjs';
import {verifiedComparison} from '../web/lib/atlas-robustness.mjs';

const studies={};
for(const name of ['desikan','destrieux']){
  studies[name]=await verifiedComparison(evidence.studies[name+'-full'].atlas,name);
}
console.log(JSON.stringify({studies,doi:evidence.doi,attribution:evidence.attribution},null,2));
