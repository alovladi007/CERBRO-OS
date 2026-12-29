// Small synthetic NIfTI-1 image for reader and cohort regression tests only.
export function maskFixture({values=[1,1,0,0,1,0,0,0],shape=[2,2,2],little=true,short=false,
  x=0,code=1,q=false,s=true,qfac=1}={}){
  const bytes=new Uint8Array(352+values.length*(short?2:1)),view=new DataView(bytes.buffer);
  const i=(k,v)=>view.setInt16(k,v,little), f=(k,v)=>view.setFloat32(k,v,little);
  view.setInt32(0,348,little);
  [3,...shape,1,1,1,1].forEach((v,j)=>i(40+2*j,v));
  i(70,short?4:2);i(72,short?16:8);
  [qfac,1.5,2,3].forEach((v,j)=>f(76+4*j,v));
  f(108,352);f(112,1);
  bytes[123]=2;
  i(252,q?code:0);i(254,s?code:0);
  f(268,x);
  [1.5,0,0,x,0,2,0,0,0,0,qfac*3,0].forEach((v,j)=>f(280+4*j,v));
  bytes.set([110,43,49,0],344);
  values.forEach((v,j)=>{ if(short)i(352+2*j,v);else bytes[352+j]=v; });
  return bytes;
}
