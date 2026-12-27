// A small print of the same valley at different hours. Only redraw on a change of light.
function paintJournalLandscape(canvas, hour) {
  const light = hour < 6 || hour >= 19 ? 'night' : hour < 9 || hour >= 16 ? 'twilight' : 'day';
  if (canvas.dataset.light === light) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const {width, height} = canvas;
  const [sky, haze, horizon, hills, forest] = {
    night:['#0a1645','#214e9a','#87b8d2','#355989','#081939'],
    twilight:['#3e4e84','#c78183','#ffcd86','#99606f','#273352'],
    day:['#386da3','#85b6cb','#ffe5a7','#558492','#123749'],
  }[light];
  let seed = 31;
  function random() {
    seed = seed * 16807 % 2147483647;
    return seed / 2147483647;
  }
  function gradient(top,bottom,colors) {
    const fill = ctx.createLinearGradient(0,top,0,bottom);
    colors.forEach((color,i) => fill.addColorStop(i/(colors.length-1),color));
    return fill;
  }
  const lake = 184;
  ctx.fillStyle = gradient(0,lake,[sky,haze,horizon]);
  ctx.fillRect(0,0,width,lake);
  ctx.fillStyle = gradient(lake,height,[horizon,haze,sky]);
  ctx.fillRect(0,lake,width,height-lake);

  const xSun = 318, ySun = light === 'twilight' ? 111 : 78;
  const glow = ctx.createRadialGradient(xSun,ySun,23,xSun,ySun,106);
  glow.addColorStop(0,'#ffce6b94');
  glow.addColorStop(1,'#ffdf9c00');
  ctx.fillStyle = glow;
  ctx.fillRect(0,0,width,lake);
  ctx.fillStyle = '#fff1ae';
  ctx.beginPath();
  ctx.arc(xSun,ySun,25,0,Math.PI*2);
  ctx.fill();
  for(let i=0;i<135;i++){
    const x = random()*width, y = random()*145;
    if(light === 'day') {
      ctx.fillStyle = '#fffbe21c';
      ctx.fillRect(x,50+Math.sin(x/75)*16+y*.42,random()*90,1+random()*2);
    } else {
      const r = i%16 === 0 ? 5 : random()*1.8;
      ctx.fillStyle = i%16 === 0 ? '#ffe590' : '#ffffefaa';
      ctx.fillRect(x-r,y,r*2,1.3);
      ctx.fillRect(x,y-r,1.3,r*2);
    }
  }
  // Translucent ripples break up the reflection at the waterline.
  for(let i=0;i<550;i++){
    const x = random()*width, y = lake+random()*(height-lake);
    ctx.fillStyle = Math.abs(x-xSun) < random()*42 ? '#fff2aab0' : '#fffce42a';
    ctx.fillRect(x,y,random()*24,random()*2);
  }
  function ridge(points,color,trees=0) {
    ctx.fillStyle = color;
    const step = width/(points.length-1);
    let noise = 0;
    for(let x=0;x<width;x++){
      const k = Math.floor(x/step);
      noise = noise*.93 + random()*4-2;
      const y = points[k]+(points[k+1]-points[k])*(x/step-k)+noise;
      const base = trees ? height : lake;
      ctx.fillRect(x,Math.floor(y),1,Math.max(0,base-Math.floor(y)));
      if(trees && y<height && x%3===0){
        const h = trees*random()**3+4;
        ctx.beginPath();
        ctx.moveTo(x,y-h);
        ctx.lineTo(x-h*.12,y+6);
        ctx.lineTo(x+h*.12,y+6);
        ctx.fill();
      }
    }
  }
  ridge([138,119,128,91,122,148,135,158,142,150,130,115,123],hills);
  ridge([112,144,153,171,167,183,196,179,166,145,125],forest+'a8');
  ridge([125,157,178,189,204,256,275,235,217,175,158],forest,52);
  ridge([176,211,223,254,279,250,205],'#081622',88);
  // A screen of type and fine grain gives the miniature its printed texture.
  ctx.font = 'bold 10px monospace';
  ctx.fillStyle = '#fff9d548';
  const type = '·.:+×*ox';
  for(let y=9;y<height;y+=10){
    for(let x=0;x<width;x+=8){
      const n = Math.sin(x/38+y/19)+Math.cos(y/14-x/51)+random();
      ctx.fillText(type[Math.floor((n+2)*type.length/5)],x,y);
    }
  }
  const print = ctx.getImageData(0,0,width,height);
  for(let i=0;i<print.data.length;i+=4){
    const grain = (random()-.5)*30;
    for(let c=0;c<3;c++) print.data[i+c]+=grain;
  }
  ctx.putImageData(print,0,0);
  canvas.dataset.light = light;
}
