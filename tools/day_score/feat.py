import pandas as pd, numpy as np, datetime as dt
def holidays(y0=2022,y1=2027):
    from pandas.tseries.holiday import USFederalHolidayCalendar
    h=set(USFederalHolidayCalendar().holidays(f'{y0}-01-01',f'{y1}-12-31'))
    # add NYC-ish extras
    for y in range(y0,y1+1):
        h.add(pd.Timestamp(y,12,24)); h.add(pd.Timestamp(y,12,31)); h.add(pd.Timestamp(y,11,1)+pd.Timedelta(0))  # placeholders trimmed below
        h.discard(pd.Timestamp(y,11,1))
    return sorted(h)
HOL=holidays()
def feats(idx, wx):
    X=pd.DataFrame(index=idx)
    doy=idx.dayofyear.values
    for k in (1,2):
        X[f's{k}']=np.sin(2*np.pi*k*doy/365.25); X[f'c{k}']=np.cos(2*np.pi*k*doy/365.25)
    for d in range(1,7): X[f'dow{d}']=(idx.dayofweek==d).astype(float)   # Mon baseline
    t=wx.reindex(idx)
    tmax=t['temperature_2m_max']*9/5+32
    X['tmax']=(tmax-60)/20; X['tmax2']=((tmax-60)/20)**2
    tmin=t['temperature_2m_min']*9/5+32
    X['tmin']=(tmin-45)/20; X['tmin2']=((tmin-45)/20)**2
    X['rain']=(t['work_rain_mm']>2.5).astype(float)       # rain falling 6am-6pm only
    # unworkable = it pours for most of the 6am-6pm working day: long duration (4h -> 0, 9h -> 1) and real volume (6 mm -> 0, 24 mm -> 1)
    X['heavy']=np.clip((t['work_rain_hours']-4)/5,0,1)*np.clip((t['work_rain_mm']-6)/18,0,1)*2
    X['snow']=(t['snowfall_sum']>0.5).astype(float)
    X['wind']=(t['windspeed_10m_max']*0.621-12)/10
    hs=pd.Series(HOL)
    dist=np.array([min(abs((d-h).days) for h in HOL) for d in idx])
    X['hol0']=(dist==0).astype(float); X['hol1']=(dist==1).astype(float)
    # week around Christmas-New Year, Thanksgiving week
    md=idx.month*100+idx.day
    X['xmas']=(((md>=1222)|(md<=102))).astype(float)
    return X
