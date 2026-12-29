// Keep the evidence lazy. Only these predeclared program choices can reach the readers.
const budgets=[5,10,20];
const baselines={
  matched:['Label-matched random','gainOverMatched'],
  uniform:['Uniform random','gainOverUniform'],
  reverse:['Within-label reversal','gainOverReverse']
};
const choices=Object.fromEntries(budgets.flatMap((percent,i)=>Object.entries(baselines).map(
  ([key,[label,gain]])=>[key+percent,{percent,i,key,label,gain}]
)));
const rules={minimum:'lower',uniform:'uniform',maximum:'upper'};

export const readerComparisons=Object.freeze({
  readerBudget:Object.freeze({
    title:'Where a third neonatal reader differed',
    route:'neonatal-agreement',
    source:Object.freeze(['Neonatal EEG observer labels','v4','Stevenson, Tapani, Lauronen and Vanhatalo · Zenodo',
      'CC BY 4.0','https://doi.org/10.5281/zenodo.4940267']),
    variants:Object.freeze(Object.fromEntries(Object.entries(choices).map(([id,c])=>
      [id,c.percent+'% · '+c.label+(id==='matched10'?' (primary)':'')]))),
    limits:'Each recording has equal weight after pooling three reader rotations. The budget applies to agreeing decisions within each pair. Proximity uses past and future disagreements. Third-reader differences cannot establish correctness or actual review time.'
  }),
  corkChoices:Object.freeze({
    title:'Choice of hour in Cork neonatal EEG',
    route:'cork-continuity',
    source:Object.freeze(['Cork neonatal EEG continuity','2.0','O’Toole et al. · Zenodo','CC BY 4.0',
      'https://doi.org/10.5281/zenodo.7477575']),
    variants:Object.freeze({
      minimum:'Recorded minimum versus mean',uniform:'Uniform choice versus shuffle',maximum:'Recorded maximum versus mean'
    }),
    limits:'Each infant supplies one complete hour per grade group. The minimum and maximum measure changes from the recorded uniform-choice mean. Only uniform choice uses the shuffled control because extrema can involve different excerpts. The range describes these infants at one unit. It is distinct from a confidence interval.'
  })
});

export async function computeReaderComparison(input,{row,contrast,near,check}) {
  check(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).length===2&&
    Object.hasOwn(input,'study')&&Object.hasOwn(input,'variant'));
  const {study,variant}=input;
  check(typeof study==='string'&&Object.hasOwn(readerComparisons,study)&&typeof variant==='string'&&
    Object.hasOwn(readerComparisons[study].variants,variant));
  if(study==='readerBudget') {
    const {verifiedNeonatalReview,neonatalReviewDigest}=await import('./neonatal-review.mjs');
    const r=await verifiedNeonatalReview();
    const {percent,i,key,label,gain}=choices[variant], b=r.budgets[i], m=b.recording;
    check(b.percent===percent&&b.primary===(percent===10)&&r.coverage.recordings===79&&r.pairRotations===237);
    near(m.proximity.mean-m[key].mean,m[gain].mean);
    return contrast(neonatalReviewDigest,r.coverage.recordings+' recordings · '+percent+'% review budget',
      'Mean dissent among reviewed decisions (%)','difference',
      row(label,m[key].mean,null,100),row('Near disagreements',m.proximity.mean,null,100),100*m[gain].mean);
  }

  const {verifiedCorkHourChoice,corkHourChoiceDigest,corkHourComparison}=await import('./cork-hour-choice.mjs');
  const r=await verifiedCorkHourChoice(), key=rules[variant], uniform=key==='uniform';
  check(r.status==='reported'&&r.selectedHours===2*r.pairedPeople&&r.selectedMinutes===60*r.selectedHours);
  const {observed,shuffled}=corkHourComparison(r,'infants',key);
  // Minima and maxima need not use identical excerpts in the two conditions.
  // Only the uniform expectation applies the same weights to all choices.
  const baseline=uniform?shuffled.value:r.observed.uniform.value;
  const subject=uniform?'Recorded uniform mean':variant==='minimum'?'Recorded minimum':'Recorded maximum';
  // Each infant contributes 60 minutes on each side. Uniform weighting over up to four
  // hours per side introduces divisors 1, 2, 3 and 4. Twelve clears all four.
  const grid=60*r.pairedPeople*12;
  const units=value=>{
    const integer=Math.round(value*grid);
    near(value,integer/grid);
    return integer;
  };
  return contrast(corkHourChoiceDigest,r.pairedPeople+' paired infants · '+r.selectedHours+' hours per choice',
    'Grades 2–3 minus grade 1 · adjacent quiet pairs/min','pairs',
    row(uniform?'Shuffled uniform mean':'Recorded uniform mean',baseline),row(subject,observed.value),
    (units(observed.value)-units(baseline))/grid);
}
