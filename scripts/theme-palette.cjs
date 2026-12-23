/**
 * Light palette bridge for the existing dark-first Tailwind application.
 * Emit only color declarations, scoped to html[data-theme="light"]. Dark
 * selectors, specificity, layouts, effects and utility tokens remain intact.
 * The same bridge covers new Tailwind classes and the older carefully tuned
 * dark rules; use CSS tokens for new UI, not hard-coded theme colors.
 */
const postcss = require('postcss');
const token = {
  canvas: [248, 246, 242],
  card: [255, 255, 255],
  ink: [35, 30, 27],
  secondary: [79, 69, 63],
  muted: [109, 96, 85],
  line: [78, 62, 48],
  orange: [161, 76, 10],
  red: [163, 37, 41],
  green: [20, 113, 73],
  blue: [27, 84, 154],
  purple: [98, 69, 145],
};
const rgb = (v,a) => 'rgb('+v.join(' ')+(a!==undefined?' / '+a:'')+')';
const clampOpacity = (a, minimum) => {
  if (a===undefined || a.startsWith('var(')) return a;
  const n=a.endsWith('%') ? Number(a.slice(0,-1))/100 : Number(a);
  return Number.isFinite(n) ? String(Math.max(minimum,n)) : a;
};
const mode = (prop) => {
  if (/^(?:color|fill|stroke|(?:-webkit-)?text-decoration-color|caret-color|--tw-placeholder-color)$/.test(prop)) return 'text';
  if (/^(?:border(?:-.+)?(?:-color)?|outline(?:-color)?|--tw-ring-color|--tw-ring-offset-color|--tw-divide-color)$/.test(prop)) return 'border';
  if (/^(?:background(?:-color|-image)?|--tw-gradient-(?:from|via|to|stops))$/.test(prop)) return 'surface';
  if (/^(?:box-shadow|text-shadow|--tw-shadow(?:-colored)?)$/.test(prop)) return 'shadow';
  return null;
};
function mapColor(r,g,b,a,kind,selector) {
  const max=Math.max(r,g,b), min=Math.min(r,g,b), range=max-min;
  const luma=.2126*r+.7152*g+.0722*b;
  const aNumber=a===undefined||a.startsWith('var(') ? 1 : a.endsWith('%') ? Number(a.slice(0,-1))/100 : Number(a);
  const isNeutral=range<=45 || (max<=48&&range<=38);
  if(kind==='shadow') {
    if(isNeutral&&luma<50&&Number.isFinite(aNumber)&&aNumber>0.12) return rgb([55,39,26],String(Math.min(.13,aNumber*.32)));
    if(isNeutral&&min>210&&aNumber<1) return rgb(token.card,a);
    return null;
  }
  if(kind==='surface') {
    // Keep photographic/dialog backdrops and masks genuinely dim.
    if (/backdrop|\.bg-black\\\//.test(selector)) return null;
    if(isNeutral&&luma<49) {
      if (luma<13) return rgb(token.canvas,a);
      return rgb(token.card,a);
    }
    if(isNeutral&&min>224&&aNumber<.98) {
      // Legacy white glass panels are opaque paper in the light theme; hover
      // and low-alpha utilities remain restrained warm ink washes.
      if (/\.bg-white(?:\s|:|$|,)|\.glass-card|\.stea-card/.test(selector) && !/\\\//.test(selector)) return rgb(token.card);
      return rgb(token.line,String(Math.min(.085,Math.max(.025,aNumber*.75))));
    }
    return null;
  }
  if(kind==='border') {
    if(isNeutral&&min>150) return rgb(token.line,a===undefined||a.startsWith('var(')?'0.17':String(Math.max(.105,Math.min(.28,aNumber*.95))));
    if(isNeutral&&luma<50) return rgb(token.line,a===undefined||a.startsWith('var(')?'0.17':String(Math.min(.30,Math.max(.12,aNumber))));
    return null;
  }
  if (isNeutral) {
    if (luma>215) return rgb(token.ink,clampOpacity(a,.64));
    if (luma>=132) return rgb(token.secondary,clampOpacity(a,.85));
    if (luma>=75) return rgb(token.muted,clampOpacity(a,.9));
    return null;
  }
  if(luma>110) {
    if(r>g*1.2&&g>b*1.13) return rgb(token.orange,clampOpacity(a,.9));
    if(r>g*1.25&&r>b*1.15) return rgb(token.red,clampOpacity(a,.9));
    if(g>r*1.16&&g>=b*.88) return rgb(token.green,clampOpacity(a,.9));
    if(b>r*1.15&&b>g*.95) return rgb(token.blue,clampOpacity(a,.9));
    if(r>140&&g>100&&b<g*.82) return rgb(token.orange,clampOpacity(a,.9));
    if(b>g*1.15&&r>g*1.1) return rgb(token.purple,clampOpacity(a,.9));
  }
  return null;
}
const colorPattern=/#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{4}|[0-9a-f]{3})(?![0-9a-f])|rgba?\(\s*(\d+)\s*[, ]\s*(\d+)\s*[, ]\s*(\d+)(?:\s*[,/]\s*(var\([^)]*\)|[\d.]+%?))?\s*\)/gi;
function recolor(value,kind,selector) {
  return value.replace(colorPattern,(match,r,g,b,a) => {
    if(match.startsWith('#')){
      let h=match.slice(1); if(h.length===3||h.length===4)h=h.split('').map(x=>x+x).join('');
      r=parseInt(h.slice(0,2),16);g=parseInt(h.slice(2,4),16);b=parseInt(h.slice(4,6),16);
      if(h.length===8)a=String(parseInt(h.slice(6,8),16)/255);
    }
    return mapColor(Number(r),Number(g),Number(b),a,kind,selector)||match;
  }).replace(/\b(?:white|black)\b/g,(match)=>{
    const isWhite=match==='white';
    return mapColor(isWhite?255:0,isWhite?255:0,isWhite?255:0,undefined,kind,selector)||match;
  });
}
const rootSelector='html[data-theme="light"]';
const scoped=s=>postcss.list.comma(s).map(part=>{
 const t=part.trim();
 if(t.startsWith(':root'))return rootSelector+t.slice(5);
 if(/^html(?:$|[.:#\s\[>+~])/.test(t))return rootSelector+t.slice(4);
 return rootSelector+' '+t;
}).join(',\n');
function plugin() {
  return {
    postcssPlugin:'stea-light-theme-palette',
    OnceExit(root) {
      // Take a snapshot before inserting generated rules to avoid revisiting
      // them. No browser JS/polling, blanket filter, or runtime DOM mutation.
      const original=[];
      root.walkRules(rule=>original.push(rule));
      for(const rule of original){
        if(rule.selector.includes('[data-theme=')||rule.selector.includes('@')||rule.parent?.type==='atrule'&&/keyframes$/.test(rule.parent.name))continue;
        let changes=[];
        rule.walkDecls(decl=>{
          let k=mode(decl.prop);
          // Both the legacy public/hero systems already use semantic vars.
          if(/^--(?:hero|stea-public)-/.test(decl.prop)){
            k=/(?:text|muted)/.test(decl.prop)?'text':/(?:line|border)/.test(decl.prop)?'border':'surface';
          }
          if(!k)return;
          const next=recolor(decl.value,k,rule.selector);
          if(next!==decl.value) changes.push(decl.clone({value:next}));
        });
        if(changes.length){
          const override=rule.clone({selector:scoped(rule.selector),nodes:[]});
          override.append(changes);
          rule.after(override);
        }
      }
    }
  };
}
plugin.postcss=true;
module.exports=plugin;
module.exports.recolor=recolor;
module.exports.scoped=scoped;
