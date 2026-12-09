// Regression: expired promotions cannot affect normal bookings.
const assert=require("node:assert/strict"),fs=require("node:fs"),{JSDOM}=require("jsdom");
const html=fs.readFileSync("booking.html","utf8"),script=fs.readFileSync("booking.js","utf8");
const dom=new JSDOM(html,{url:"https://example.test/booking",runScripts:"outside-only",pretendToBeVisual:true});
const w=dom.window;
w.HTMLElement.prototype.scrollIntoView=function(){};
w.matchMedia=q=>({matches:q.includes("740"),addEventListener(){}});
w.Date.now=()=>Date.parse("2027-01-01T12:00:00Z");
let offerRequests=0;
w.fetch=async(url)=>{if(String(url).includes("automatic-offer-status")){offerRequests++;return {ok:true,json:async()=>({active:true,code:"FREEHOLE_NOV26",discountAmount:100})};}throw new Error("Unexpected test request: "+url);};
const $=id=>w.document.getElementById(id);
const click=s=>w.document.querySelector(s).click();
const setGolf=n=>{const e=$("golfRange");e.value=String(n);e.dispatchEvent(new w.Event("input",{bubbles:true}));};
(async()=>{
  w.eval(fs.readFileSync("selection-pricing.js","utf8"));
  w.eval(script);
  assert.equal($("bookingNovemberOffer"),null);
  assert.equal(w.document.querySelector(".promo-bar-text"), null);
  assert.ok($("promoInput"), "Checkout still accepts other promo codes");
  w.OTGGDateVerified({weddingDate:"2027-08-14",venueName:"Test venue",venuePostcode:"CH1 1AA",travelFee:40},true);
  click('[data-package="classic_collection"]');
  click("#next0");
  for(const [n,total] of [[1,"£340"],[2,"£440"],[3,"£515"],[4,"£590"],[5,"£640"]]){
    setGolf(n);assert.equal($("totalPrice").textContent,total);assert.equal($("automaticDiscountLine").hidden,true);
  }
  assert.doesNotMatch($("customControls").textContent,/NOVEMBER OFFER|FREE/);
  w.dispatchEvent(new w.Event("focus"));
  await Promise.resolve();
  assert.equal(offerRequests,0);
  for(const path of ["styles.css","booking.css"])assert.doesNotMatch(fs.readFileSync(path,"utf8"),/\.promo-bar-text\s*\{\s*visibility\s*:\s*hidden/);
  console.log("PASS: January full golf prices, no expired offer request, and promo entry stays available");
  dom.window.close();
})().catch(e=>{console.error(e);process.exitCode=1;dom.window.close();});
