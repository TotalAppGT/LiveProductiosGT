C=$(docker ps --filter name=liveproductions --format '{{.Names}}' | head -1)
docker exec $C node -e "
const {PrismaClient}=require('@prisma/client');
(async()=>{const p=new PrismaClient();const n=await p.order.count();const o=await p.order.findMany({select:{orderNumber:true,eventDate:true,eventName:true},orderBy:{orderNumber:'asc'}});console.log('COUNT',n);console.log(JSON.stringify(o));await p.\$disconnect();})();
"