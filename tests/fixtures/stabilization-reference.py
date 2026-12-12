"""Generate independent reference values for recently introduced tools."""
import json
from pathlib import Path
import numpy as np
import scipy
from scipy.stats import linregress
import sklearn
from sklearn.metrics import cohen_kappa_score

x=np.array([-4,-2,0,3,6],dtype=float)
y=np.array([-7.3,-3.2,0.8,7.0,13.4])
vx=np.array([-3,1,4],dtype=float)
vy=np.array([-5.4,2.9,9.1])
fit=linregress(x,y)
residuals=fit.slope*vx+fit.intercept-vy
first=[1,1,0,0,1,1,0,0,1,0]
second=[1,0,0,1,1,1,0,0,0,0]
fixture={'versions':{'numpy':np.__version__,'scipy':scipy.__version__,'sklearn':sklearn.__version__},
  'calibration':{'input':{'device':'synthetic','firmware':'1','channel':'A','unit':'uV','tolerance':.5,
                           'calibration':{'session':'A','pairs':np.stack([x,y],axis=1).tolist()},
                           'validation':{'session':'B','pairs':np.stack([vx,vy],axis=1).tolist()}},
                'gain':fit.slope,'offset':fit.intercept,'rms':float(np.sqrt(np.mean(residuals**2))),
                'peak':float(np.max(np.abs(residuals)))},
  'agreement':{'records':[{'first':'include' if a else 'exclude','second':'include' if b else 'exclude'} for a,b in zip(first,second)],'kappa':cohen_kappa_score(first,second)}}
Path(__file__).with_suffix('.json').write_text(json.dumps(fixture,indent=2)+'\n')
