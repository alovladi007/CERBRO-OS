"""Independent standard-library reference for the synthetic lab scenarios."""
import json, math, statistics as s
from pathlib import Path
def rms(a,b): return math.sqrt(s.mean((x-y)**2 for x,y in zip(a,b)))
def binary(y,p):
    tp=sum(a==b==1 for a,b in zip(y,p)); tn=sum(a==b==0 for a,b in zip(y,p))
    fp=sum(a==0 and b==1 for a,b in zip(y,p)); fn=sum(a==1 and b==0 for a,b in zip(y,p))
    return {'tp':tp,'tn':tn,'fp':fp,'fn':fn,'sensitivity':tp/(tp+fn),'specificity':tn/(tn+fp),'precision':tp/(tp+fp) if tp+fp else None,'balancedAccuracy':(tp/(tp+fn)+tn/(tn+fp))/2}
rows=[]
for c in range(3):
    y=[0,1,0,-1,0,1,0,-1]; obs=y.copy();obs[2]+=c;obs[6]-=c
    a=list(range(1,7)); b=[2*x+(-c if i%2==0 else c) for i,x in enumerate(a)]
    score=[-3,-2,-1,1,2,3]; labels=[0,0,0,1,1,1]
    truth=[0,1,0,0,1,0,1,0]; scores=[.1,.9,.2,.3,.85,.35,.75,.2]
    t=[0,1,2,2,3,2,1,0]; p=[(v+1)%4 if i<c else v for i,v in enumerate(t)]
    po=sum(x==y for x,y in zip(t,p))/8; pe=sum(t.count(k)*p.count(k) for k in range(4))/64
    ages=[4,6,8,10,12,14]; values=[2*x+(-c if i%2==0 else c) for i,x in enumerate(ages)]
    slope,intercept=s.linear_regression(ages,values); pred=[slope*x+intercept for x in ages]
    pos=[v-.1*c for v in [.4,.5,.6]]; neg=[v+.05*c for v in [.1,.2,.3]]
    overlap=4-c
    rows.append({
      'signal-reliability':{'rmse':rms(y,obs),'peakAbsoluteResidual':c,'artifactSamples':2 if c else 0},
      'multimodal':{'pearsonR':s.correlation(a,b),'pairedObservations':6},
      'digital-twin':{'slope':2,'intercept':1,'heldoutRMSE':math.sqrt(2*c*c/3),'heldoutN':3},
      'foundation':{'meanBaselineRMSE':rms([6,8,10],[2.5]*3),'interpolationRMSE':c,'maskedValues':3},
      'bci':binary(labels,[int(v>c) for v in score]),
      'epilepsy':binary(truth,[int(v+(-.2 if t else .15)*c>=.5) for t,v in zip(truth,scores)]),
      'sleep':{'accuracy':po,'kappa':(po-pe)/(1-pe),'epochs':8},
      'pediatric':{'slope':slope,'youngerRMSE':rms(values[:3],pred[:3]),'olderRMSE':rms(values[3:],pred[3:])},
      'critical-care':{'lowAmplitudeFraction':sum(v/(1+c)<.25 for v in [.1,.2,.4,.8,.3,1,.9,.2])/8,'epochs':8,'threshold':.25},
      'degeneration':{'meanSlope':s.mean([-1,-2,-1-c/2]),'individualSlopes':[-1,-2,-1-c/2],'subjects':3},
      'stroke':{'auc':sum((1 if a>b else .5 if a==b else 0) for a in pos for b in neg)/9,'positiveExamples':3,'negativeExamples':3},
      'oncology':{'dice':overlap/4,'jaccard':overlap/(8-overlap),'intersection':overlap,'union':8-overlap}
    })
Path(__file__).with_suffix('.json').write_text(json.dumps(rows,indent=2)+'\n')
