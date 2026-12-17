// This limiter belongs to the demonstration. Both MuJoCo and the world
// model receive its output. The learned controller has no force channel.
const DT=.02;
const horizontal=3.0, upward=1.05, downward=1.45;
const pull=360, lift=118, press=195;
const unit=x=>Math.max(0,Math.min(1,x));

// A tilted push spends part of both allowances. Preserve the exact direction.
export function ceiling(held,z){
  const h=held?pull:horizontal;
  const v=held?(z>0?lift:press):(z>0?upward:downward);
  return 1/Math.sqrt((1-z*z)/(h*h)+z*z/(v*v));
}

// Keep a margin to the evaluation cutoffs (0.25 m and 0.8 in vertical alignment).
// Rate terms reduce the next input even before the body has tipped far.
function margin(q,v){
  const tilt=2*(q[4]*q[4]+q[5]*q[5]);
  const height=Math.abs(q[2]-.735);
  return unit(Math.min(
    (.135-height)/.076, (.23-tilt)/.175, (1.63-Math.abs(v[2]))/1.1,
    (4.6-Math.hypot(v[0]-1.2,v[1]))/2.3,
    (6.5-Math.hypot(v[3],v[4]))/3.5
  ));
}

export class BalanceGuard {
  constructor(mass,credit=1){this.mass=mass;this.credit=credit;}
  reset(){this.credit=1;}

  // A shared impulse allowance prevents stacking short or reversed gestures.
  // All updates happen once per simulated control interval, never on pointer events.
  step(q,v,impulse,force){
    const available=margin(q,v);
    let credit=this.credit;
    let limited=false;
    const bound=(raw,held)=>{
      if(!raw)return null;
      const mag=Math.hypot(...raw);
      if(!Number.isFinite(mag)||mag<1e-8)return null;
      const z=raw[2]/mag;
      const capacity=ceiling(false,z)*(held?this.mass/DT:1);
      const peak=ceiling(held,z);
      // Taper a long drag smoothly as the allowance runs down.
      const amount=Math.min(mag, peak*available, capacity*credit*(held ? .25 : 1));
      if(amount<mag-1e-5)limited=true;
      if(amount<1e-8)return null;
      credit-=amount/capacity;
      return Array.from(raw,x=>x*amount/mag);
    };
    const jump=bound(impulse,false);
    const push=bound(force,true);
    this.credit=unit(credit+DT*available*((force||impulse) ? .38 : .82));
    return {impulse:jump,force:push,limited};
  }
}
