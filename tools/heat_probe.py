import csv,collections,sys
f=open('tools/cache/heat_tickets.csv',newline='')
r=csv.DictReader(f); n=0; bbl=0; addr=0; both=0; none=0; yrs=collections.Counter(); boros=collections.Counter(); ua=set(); ub=set(); mx=''
for row in r:
    n+=1; yrs[row['violation_date'][:4]]+=1; boros[row['violation_location_borough']]+=1; mx=max(mx,row['violation_date'][:10])
    b=bool(row['violation_location_block_no'] and row['violation_location_lot_no'])
    h=row['violation_location_house'].strip(); s=row['violation_location_street_name'].strip()
    a=bool(h and s and h[:1].isdigit())
    bbl+=b; addr+=a; both+=(a and b); none+=(not a and not b)
    if a: ua.add((row['violation_location_borough'],h,s))
    if b: ub.add((row['violation_location_borough'],row['violation_location_block_no'],row['violation_location_lot_no']))
print('rows',n,'latest',mx); print(sorted(yrs.items())); print(boros.most_common())
print('have block/lot',bbl,'have numeric house+street',addr,'both',both,'neither',none)
print('unique addresses',len(ua),'unique BBL',len(ub))
