"""Reference technical pricer for Atlas demo (deterministic). Fictitious data."""
import json, math, copy
SEED='erseed/'
def load(f): return json.load(open(f))

def chain_ladder_ldfs(tri, ages):
    # volume-weighted age-to-age factors over reported rows
    rows=[r['cumulative'] for r in tri if r['cumulative']]
    f=[]
    for j in range(len(ages)-1):
        num=sum(r[j+1] for r in rows if len(r)>j+1); den=sum(r[j] for r in rows if len(r)>j+1)
        f.append(num/den if den else 1.0)
    cdf=[1.0]*len(ages)
    for j in range(len(ages)-2,-1,-1): cdf[j]=cdf[j+1]*f[j]
    return f,cdf

def layer_loss(x,att,lim): return max(0.0,min(x-att,lim))

def price(req, terms, cat, lh, a, overrides=None):
    a=copy.deepcopy(a)
    if overrides:
        for k,v in overrides.items():
            cur=a
            ks=k.split('.')
            for kk in ks[:-1]: cur=cur[kk]
            cur[ks[-1]]=v
    val_year=int(lh['valuationDate'][:4])
    ages=lh['developmentAgesMonths']
    f,cdf=chain_ladder_ldfs(lh['incurredTriangle'],ages)
    years=list(range(a['experience']['periodStart'],a['experience']['periodEnd']+1))
    n_years=len(years)
    events=[]
    for e in lh['events']:
        age=(val_year-e['accidentYear']+1)*12
        idx=ages.index(age) if age in ages else len(ages)-1
        dev=cdf[idx] if a['experience']['applyDevelopment'] else 1.0
        events.append(dict(event=e['event'],accidentYear=e['accidentYear'],indexed=e['grossIncurredIndexed'],ageMonths=age,cdf=round(dev,4),ultimate=e['grossIncurredIndexed']*dev,imputed=False))
    for b in req['adjustmentsFromExposureReconstruction']['lossHistoryBackfills']:
        events.append(dict(event=b.get('event',f"AY{b['accidentYear']} aggregate")+" (imputed)",accidentYear=b['accidentYear'],indexed=b['restatedIndexed'],ageMonths=None,cdf=1.0,ultimate=b['restatedIndexed'],imputed=True))
    # EL adjustment factors for exposure view
    adj=req['adjustmentsFromExposureReconstruction']
    aal=cat['aalByPeril']; aA={p['peril']:p['vendorA'] for p in aal}; aB={p['peril']:p['vendorB'] for p in aal}
    totB=sum(aB.values())
    fB=1.0; fA=1.0; factors=[]
    if adj['vendorBFloodReplacement']['apply']:
        newB=totB-aB['flood']+aA['flood']*a['exposure']['vendorBFloodFromVendorAScale']
        x=newB/totB; fB*=x; factors.append(dict(id='ADJ-FLOOD-B',vendor='Vendor B',factor=round(x,4),basis='Replace broker flood load (12% of windstorm) with Vendor A flood AAL'))
    if adj['vendorBTivGrossUp']['apply']:
        x=adj['vendorBTivGrossUp']['scheduleTiv']/adj['vendorBTivGrossUp']['modelledTiv']; fB*=x
        factors.append(dict(id='ADJ-TIV-B',vendor='Vendor B',factor=round(x,4),basis=adj['vendorBTivGrossUp'].get('basis','Gross up for 24,300 dropped locations (pro rata TIV)')))
    bi=adj.get('vendorBBiGrossUp')
    if bi and bi['apply']:
        x=1+bi['biTivExcluded']/(bi['modelledTiv']-bi['biTivExcluded']); fB*=x
        factors.append(dict(id='ADJ-BI-B',vendor='Vendor B',factor=round(x,4),basis='Gross up pro rata for business interruption values that Vendor B does not model'))
    dq=sum(l['loadPct'] for l in a['exposure']['dataQualityLoads'] if l['appliesWhen'] in adj['openIssues'])
    wA=a['exposure']['blendWeightVendorA']
    out=[]; lyr_terms={l['name']:l for l in terms['layers']}
    lp=a['loadings']
    for lc in cat['layerLossCost']:
        name=lc['layer']; t=lyr_terms[name]; L=t['limit']; att=t['attachment']
        elA=lc['expectedLossVendorA']*fA; elB=lc['expectedLossVendorB']*fB
        elExpo=(wA*elA+(1-wA)*elB)*(1+dq)*a['exposure'].get('shock',1.0)
        rec=[]; total=0; hits=0
        for e in events:
            r=layer_loss(e['ultimate'],att,L)
            if r>0: hits+=1; rec.append(dict(event=e['event'],accidentYear=e['accidentYear'],recovery=round(r)))
            total+=r
        burn=total/n_years
        cr=a['credibility']
        Z=min(cr['maxZ'],math.sqrt(hits/cr['fullCredibilityEventCount'])) if cr['method']=='sqrt_event_count' else cr['fixedZ'][name]
        el=Z*burn+(1-Z)*elExpo
        # risk load: cost of capital on layer 1-in-200 loss net of EL, diversification credit
        oep=sorted(cat['oep'],key=lambda r:r['returnPeriod'])
        rp=lp['capitalReturnPeriod']; g=[r for r in oep if r['returnPeriod']==rp][0]['blended']*a['exposure'].get('shock',1.0)
        cap=max(0.0,layer_loss(g,att,L)-el)*lp['diversificationFactor']
        risk=cap*lp['costOfCapital']
        net_req=el+risk
        gross_div=1-lp['brokerage']-lp['internalExpense']
        reinst=1+el/L*lp['reinstatementPremiumPct'] if lp['creditReinstatementPremium'] else 1.0
        prem=net_req/gross_div/reinst
        tech_rol=prem/L
        floor=lp.get('minimumRateOnLine')
        floored=bool(floor and tech_rol<floor)
        if floored: tech_rol=floor; prem=floor*L
        prop=t['proposedRateOnLine']; adequacy=prop/tech_rol
        bands=a['recommendation']
        if adequacy>=bands['adequateMin']: rec_code='ACCEPT'
        elif adequacy>=bands['marginalMin']: rec_code='ACCEPT_WITH_NOTE'
        else: rec_code='COUNTER_OFFER'
        step=bands['roundRolTo']
        counter=math.ceil(tech_rol/step-1e-9)*step if rec_code=='COUNTER_OFFER' else None
        out.append(dict(layer=name,limit=L,attachment=att,
            exposure=dict(elVendorA=round(elA),elVendorB=round(elB),elBlendedAdjusted=round(elExpo),dataQualityLoadPct=dq),
            experience=dict(years=n_years,eventsHittingLayer=hits,recoveries=rec,burningCost=round(burn)),
            credibilityZ=round(Z,4),expectedLoss=round(el),lossOnLine=round(el/L,4),
            capital=dict(returnPeriod=rp,groundUpLoss=round(g),layerLoss=round(layer_loss(g,att,L)),allocatedCapital=round(cap)),
            riskLoad=round(risk),minimumRateOnLineApplied=floored,technicalPremium=round(prem),technicalRateOnLine=round(tech_rol,4),
            proposedRateOnLine=prop,proposedPremium=round(prop*L),adequacyRatio=round(adequacy,4),
            recommendation=rec_code,counterOfferRateOnLine=round(counter,4) if counter else None))
    tot_tech=sum(o['technicalPremium'] for o in out); tot_prop=sum(o['proposedPremium'] for o in out)
    return dict(layers=out,adjustmentFactors=factors,ldfs=[round(x,4) for x in f],cdfs=[round(x,4) for x in cdf],
        events=[dict(e,ultimate=round(e['ultimate'])) for e in events],
        programme=dict(technicalPremium=tot_tech,proposedPremium=tot_prop,adequacyRatio=round(tot_prop/tot_tech,4)))

def rate_change(terms, prior_terms, cat, prior_cat):
    pt={l['name']:l for l in prior_terms['layers']}; pc={l['layer']:l for l in prior_cat['layerLossCost']}
    out=[]
    for l,c in zip(terms['layers'],cat['layerLossCost']):
        p=pt[l['name']]; q=pc[l['name']]
        rolchg=l['proposedRateOnLine']/p['rateOnLine']-1
        lol_cur=c['expectedLossBlended']/l['limit']; lol_pr=q['expectedLossBlended']/p['limit']
        lolchg=lol_cur/lol_pr-1
        risk_adj=(1+rolchg)/(1+lolchg)-1
        out.append(dict(layer=l['name'],priorRateOnLine=p['rateOnLine'],proposedRateOnLine=l['proposedRateOnLine'],rolChangePct=round(rolchg,4),
          priorLossOnLine=round(lol_pr,4),currentLossOnLine=round(lol_cur,4),lossOnLineChangePct=round(lolchg,4),riskAdjustedRateChangePct=round(risk_adj,4),
          structureChanged=p['limit']!=l['limit'] or p['attachment']!=l['attachment']))
    return out
