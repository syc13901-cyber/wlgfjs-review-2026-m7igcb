![](data:image/x-emf;base64...)

课程实践报告

![](data:image/png;base64...)

**课程<u>网络攻防技术(314006040)</u>**

**课序号<u>2</u>**

**作业名称实验-DNS 欺骗实验**

**评分**

**姓名**<u>（已隐去）</u>**学号**<u>（已隐去）</u>

**评阅意见**

# 作业题目

本实验以 SEED 的 DNS 欺骗实验为内容，用 Docker 容器搭建用户机、本地 DNS 服务器、攻击者的权威服务器和攻击机，先完成本地 DNS 欺骗的五个任务，再尝试远程（Kaminsky）DNS 缓存投毒攻击。具体任务如下：

（1）搭建并验证 DNS 实验环境：确认本地 DNS 服务器的转发配置、用户机的解析指向、攻击者权威服务器上的 attacker32.com 与伪造的 example.com 区都能正常工作。

（2）任务 1 直接欺骗用户机：嗅探用户发给本地 DNS 的查询，伪造“来自 DNS 服务器”的应答抢先回复，让用户拿到假地址。

（3）任务 2 缓存投毒：嗅探本地 DNS 服务器去问权威服务器时的出站查询，冒充权威服务器回复，把假答案写进它的缓存。

（4）任务 3 投毒 NS 记录：在 Authority 段塞入 example.com 的 NS 记录，使整个域的解析都交给攻击者。

（5）任务 4 给另一个域塞 NS：查询的仍是 example.com，但 Authority 段同时写 google.com 的 NS，观察 BIND 会缓存哪一条。

（6）任务 5 伪造 Additional 段：在附加段放入三条 A 记录，观察哪些会被缓存、哪些被丢弃。

（7）远程实验：构造请求与响应的模板、用 C 程序发起 Kaminsky 攻击，验证缓存中的 NS 是否被替换。

（8）对观察到的现象给出解释，列出关键代码片段并说明。

# 实验过程

**（一）DNS 解析与缓存投毒的基本原理**

用户把域名交给本地 DNS 服务器（递归解析器）后，若缓存里没有答案，解析器会从根服务器开始逐级询问：根返回 .com 的 NS，顶级域返回 example.com 的 NS，最后由 example.com 的权威服务器给出 A 记录。解析器会把沿途得到的答案按 TTL 缓存起来，下次直接命中缓存。

缓存投毒的关键在于：解析器在等待权威服务器回答时，只校验源 IP、源端口、事务 ID、问题名这四个要素，先到先信。攻击者若能在真正的应答到达之前，伪造一个四要素全部吻合的应答，解析器就会接受并写入缓存；此后所有用户都会拿到这个假地址。本地实验之所以容易，是因为攻击者与 DNS 服务器在同一网段，可以嗅探到出站查询，从而知道事务 ID 和源端口；远程实验看不到查询，只能在 16 位的事务 ID 上盲猜，并且要用不断变化的随机域名来绕开“缓存导致无法重复攻击”的问题。

此外，现代解析器还有两道防线：一是只接受与查询相关的 Authority 记录（域内检查，bailiwick）；二是对 Additional 段的数据基本不采信。任务 4、任务 5 就是用来观察这两道防线的。

**（二）实验环境**

本地实验用 5 个容器：用户机 10.9.0.5、本地 DNS 服务器 10.9.0.53（BIND9，查询源端口固定 33333）、攻击者的权威服务器 10.9.0.153（托管 attacker32.com 与伪造的 example.com）、攻击机（host 模式，地址即网桥的 10.9.0.1）、路由器 10.9.0.11。远程实验用 4 个容器，没有路由器。两组实验都使用 10.9.0.0/24，因此必须先后启动。

构建容器时先执行 docker-compose build，再 docker-compose up -d。图 1 是环境就绪后的容器列表与网卡状态。

![](data:image/png;base64...)

图1 实验环境：5 个容器全部运行，ens33 拿到 192.168.141.132

**（三）基线验证**

在用户容器里执行三条 dig。第一条问 ns.attacker32.com，因为本地 DNS 配置了 attacker32.com 的转发区，答案应当来自攻击者（10.9.0.153）；第二条问 www.example.com，应当得到互联网上的真实地址；第三条直接问攻击者的假 example.com 区，应当得到区文件里的 1.2.3.5。

![](data:image/png;base64...)

图2 基线：转发区返回 10.9.0.153，真实解析返回 Cloudflare 地址，攻击者区返回 1.2.3.5

这里有一个与实验讲义不一致的地方：讲义写 example.com 的真实地址是 93.184.216.34，权威服务器是 a.iana-servers.net。实测发现 example.com 早已迁到 Cloudflare，权威服务器是 hera.ns.cloudflare.com 与 elliott.ns.cloudflare.com，真实地址是 104.20.23.154 这类会变化的地址。这一点在后面远程实验里直接决定了攻击能否成功，详见问题与分析部分。

**（四）任务 1：直接欺骗用户机**

攻击脚本嗅探用户机（10.9.0.5）发给 DNS 服务器（10.9.0.53）的查询，一旦看到 www.example.com，立刻构造一个源地址为 10.9.0.53、源端口为 53、事务 ID 与查询相同的应答，直接发给用户机。核心代码如下：

def spoof\_dns(pkt):
 if DNS in pkt and b'www.example.com' in pkt[DNS].qd.qname:
 ip = IP(src=pkt[IP].dst, dst=pkt[IP].src)
 udp = UDP(sport=53, dport=pkt[UDP].sport)
 ans = DNSRR(rrname=pkt[DNS].qd.qname, type='A',
 ttl=259200, rdata='1.2.3.4')
 dns = DNS(id=pkt[DNS].id, aa=1, rd=0, qr=1, qdcount=1,
 ancount=1, nscount=0, arcount=0, qd=pkt[DNS].qd, an=ans)
 send(ip/udp/dns)
sniff(iface='br-xxxx', filter='udp and src host 10.9.0.5 and dst port 53',
 prn=spoof\_dns)

![](data:image/png;base64...)

图3 任务 1：用户拿到 1.2.3.4，flags 里有 aa 没有 ra，缓存中查不到这条记录

结果是用户机拿到 1.2.3.4，应答头里 flags 为 qr aa（没有 ra，因为是我们自己拼的头），查询耗时 60 毫秒，远快于真实解析的一秒左右；而在 DNS 服务器上查缓存，1.2.3.4 出现 0 次，说明这一击只骗到了用户机本身，没有污染缓存。

**（五）任务 2：缓存投毒**

要把假答案写进缓存，就得骗 DNS 服务器本身。它的出站查询源端口被配置成固定的 33333，并且事务 ID 是明文传输的，所以只要嗅探到出站查询再冒充权威服务器回复即可。脚本的过滤条件从用户的查询换成了 DNS 服务器的出站查询：

sniff(iface='br-xxxx',
 filter='udp and src host 10.9.0.53 and dst port 53', prn=spoof\_dns)
# 应答里 src = 被查询的权威服务器,dport = 33333,id 与查询相同

![](data:image/png;base64...)

图4 任务 2：攻击脚本投毒成功，用户拿到 1.2.3.4，缓存第 97 行出现假 A 记录

用户机再查 www.example.com 就得到 1.2.3.4，TTL 259200 秒；在 DNS 服务器上执行 rndc dumpdb -cache 后 grep，可以看到 www.example.com 的 A 记录就是 1.2.3.4。一次投毒，三天内所有用户都会去攻击者的地址。

**（六）任务 3：投毒 NS 记录，劫持整个域**

任务 2 只毒了一个名字，任务 3 要在 Authority 段加一条 example.com 的 NS 记录，把整个域的解析都交出去：

ans = DNSRR(rrname=pkt[DNS].qd.qname, type='A', ttl=259200, rdata='1.2.3.4')
ns = DNSRR(rrname='example.com', type='NS', ttl=259200,
 rdata='ns.attacker32.com')
dns = DNS(id=pkt[DNS].id, aa=1, rd=0, qr=1, qdcount=1,
 ancount=1, nscount=1, arcount=0, qd=pkt[DNS].qd, an=ans, ns=ns)

![](data:image/png;base64...)

图5 任务 3：mail/ftp.example.com 也被导向攻击者（1.2.3.6），缓存出现 example.com 的 NS 记录

投毒后 www.example.com 仍返回 1.2.3.4，而 mail.example.com、ftp.example.com 这些缓存里本来没有的名字，被本地 DNS 转去问 ns.attacker32.com，拿到攻击者区文件里通配符给出的 1.2.3.6，说明整个 example.com 域都落入了攻击者手里。

**（七）任务 4：给另一个域塞 NS**

查询的仍然只有 www.example.com，但 Authority 段同时写 example.com 和 google.com 两条 NS。结果 attacker32 命中 1 条，google 命中 0 条。

![](data:image/png;base64...)

图6 任务 4：attacker32 计数为 1，google 计数为 0

这说明 BIND 做了域内（bailiwick）检查：只接受与本次查询相关、并且是查询名祖先域的 Authority 记录。google.com 与 www.example.com 毫无关系，属于越权数据，直接被丢弃。所以想靠一次投毒通吃所有域是行不通的，每毒一个域都要单独打一次。

**（八）任务 5：Additional 段的缓存行为**

在 Additional 段放入三条 A 记录：ns.attacker32.com（与 Authority 里的 NS 对应）、ns.example.net（名字对不上）、www.facebook.com（完全无关），然后分别 grep。

![](data:image/png;base64...)

图7 任务 5：三条 grep 全为 0，Additional 段一条都没有进缓存

实测三条都没进缓存，连按理说应当作为胶水被缓存的 ns.attacker32.com 也没有。这与讲义 2020 年的写法不同（当时 BIND 9.11 会缓存胶水）。原因是 BIND 9.16 对 Additional 段更严格：它认为附加段只是顺带提供的信息，自己需要时会重新查询，不直接写入缓存。这也从反面说明：只有 Answer 段才是解析器必须采信的部分，伪造它的收益最大。

**（九）远程 Kaminsky 实验**

远程实验里攻击者看不到查询，只能自己发查询制造窗口，再盲猜事务 ID 狂发应答。用 Scapy 生成两个模板：ip\_req.bin（查询 aaaaa.example.com）与 ip\_resp.bin（伪造的应答），C 程序读入模板，每轮改几个字节后高速发出。图 8 是远程实验的 4 个容器与基线，图 9 是模板的字节内容。

![](data:image/png;base64...)

图8 远程实验：4 个容器（无路由器）与基线解析

![](data:image/png;base64...)

图9 远程实验：请求/响应模板的字节与字段

远程实验里最关键的发现是：用带答案的应答加 Authority 段这种写法，BIND 9.16 完全不认，只会把 Answer 段写进缓存，Authority 段被忽略；必须改成推荐（referral）格式，即 ancount=0、只带 Authority 的 NS、aa=0，才会被当成委派信息接受。用推荐格式单独发一次，缓存里立刻出现 example.com 的 NS：

## 推荐型应答(没有 Answer 段,只有 NS,aa=0)
dns = DNS(id=pkt[DNS].id, aa=0, qr=1, rd=0,
 qdcount=1, ancount=0, nscount=1, arcount=0,
 qd=q, ns=DNSRR(rrname='example.com', type='NS',
 ttl=259200, rdata='ns.attacker32.com'))
# 结果:ab1cd/ef2gh.example.com -> 1.2.3.6,mail.example.com -> 1.2.3.6
# 缓存:73:example.com. 863994 NS ns.attacker32.com. <- 投毒成功

把同样的报文做成 C 程序的盲发洪泛后，攻击同样成功了：程序每轮先发一个随机名字制造窗口，再连发 300 个事务 ID、每个 ID 分别冒充 6 台权威服务器，通常几秒到几十秒内就能撞上正确的事务 ID。图 10 是缓存被替换后的验证：缓存里 example.com 的 NS 已经变成 ns.attacker32.com，域内任意名字都被导向攻击者。

![](data:image/png;base64...)

图10 远程 Kaminsky 攻击成功：缓存 NS 被替换，www/mail 均解析到攻击者给出的地址

过程中也踩了两个与报文无关的坑。一是三层路径下高频发送时，内核会把部分源 IP 的 UDP 源端口改成随机值（53 变成 18、258、362 等），BIND 认为应答不匹配而丢弃；二是改用 AF\_PACKET 二层注入后端口不再被改，但必须自己计算 IP 头和 UDP 的校验和，漏算任何一个，包在抓包里看得见、BIND 却一个都不处理。这两点都写进了代码注释，也是 attack.c 里保留两种发送模式的原因。

**（十）问题与分析**

1. 虚拟机连不上网。实验一开始 ens33 是 DOWN，所有网卡在 NetworkManager 里都是 unmanaged。检查发现 /var/lib/NetworkManager/NetworkManager.state 里 NetworkingEnabled=false，即 NetworkManager 的全局开关被关掉了，开机时没有人去申请 DHCP，租约停在 11 月 30 日。执行 nmcli networking on 后立刻用 Wired connection 1 连上并拿到 192.168.141.132，连接是 autoconnect 的，重启也能自动恢复。

2. DNS 被代理的 fake-IP 劫持。主机上开着 clash 的 TUN 模式，它把 53 端口全部劫持，VM 里 dig 任何名字都返回 198.18.x.x。这会让真实地址与伪造地址的对比彻底失真。解决方法是给实验需要的 49 个 DNS 服务器地址（13 台根、13 台顶级域、example.com 的 6 台权威、Cloudflare 的 15 台、以及旧的 2 台）各加一条指向物理网关的 /32 路由，让它们绕开 TUN；这些路由不是持久的，主机重启即消失，不影响日常使用。

3. example.com 已迁到 Cloudflare。讲义里的 199.43.133.53/135.53 已经不是实际被查询的服务器，远程实验如果照抄，#define 的地址与 BIND 实际去问的服务器不一致，源地址对不上，应答会被直接丢弃。必须先用 dig NS example.com 核对，再按实测的 6 个地址填写。

4. BIND 9.16 的两处行为差异。一是正向应答里附带的 Authority 段不再被采信（本地任务 3 能成功，是因为本地实验的解析路径与远程不同，远程必须用推荐格式）；二是 Additional 段的数据一律不缓存。这两点都与讲义 2020 年的描述不一致，报告里按实测记录并解释了原因。

5. 源端口被改写与校验和。高频发送伪造包时，三层路径下内核会把部分源 IP 的 UDP 源端口改成随机值（53 变成 18、258、362），BIND 认为应答不匹配直接丢弃；改用 AF\_PACKET 二层注入后端口恢复正常，但发送路径绕过了 IP 层，必须自己计算 IP 头校验和与 UDP 校验和，漏算任何一个，包在抓包里看得见、BIND 却一个都不处理。这两个问题都只在“自己造包”时出现，是本次实验花时间最多的部分，也说明了抓包对照的重要性：先确认包被对端接受，再去调命中率。

**心得体会**

这次实验让我第一次完整地看到 DNS 解析的幕后：平时一条 dig 命令零点几秒就返回，背后其实是根、顶级域、权威服务器逐级询问再缓存。缓存投毒之所以危险，就在于它攻击的不是某一次查询，而是解析器记下来的那份记忆；一旦写进去，受影响的是所有用户、长达 TTL 那么久。

本地与远程两个部分的对比让我理解了能不能看见查询这件事的分量。本地实验里，嗅探到出站查询就等于拿到了事务 ID 和源端口，攻击几乎是必成的；远程实验里这两个值都变成未知，只能靠 16 位的事务 ID 盲猜，还要不断换随机域名来制造新的窗口。Kaminsky 攻击的精髓就是换名字，用一个接一个的新名字把缓存导致无法重复攻击这个障碍绕过去。

实验里最耗时的不是写攻击代码，而是搞清楚为什么看起来都对的报文却不生效。BIND 9.16 会忽略正向应答里的 Authority 段、会丢弃 Additional 段的数据、还会在洪泛时被本机网络栈改写源端口，这些都不是书上写的，只能靠抓包一点点对照出来。我最后养成的习惯是：先用精确匹配的方式确认报文结构能被接受，再去解决盲猜的命中率，否则两个变量混在一起，根本不知道该改哪一边。

环境问题同样占了不少时间：虚拟机网卡被 NetworkManager 的全局开关关掉、主机的代理 TUN 把 DNS 改成 fake-IP、example.com 悄悄迁到了 Cloudflare。这些问题和 DNS 协议本身无关，却能让实验结果全部失真。后来我先做了一份基线验证清单（转发区、真实解析、攻击者区三条 dig），每次环境变化都先跑一遍，才把后面的排查建立在可信的数据上。

最后，这个实验也让我对防御有了具体的认识：源端口随机化把猜中概率从 1/65536 降到 1/65536 再乘以端口数；DNSSEC 让伪造的应答无法通过签名校验；bailiwick 检查让无关域的记录进不了缓存；而 Additional 段不缓存则直接砍掉了顺带投毒的路子。这些机制单独看都不起眼，叠在一起才让今天的 DNS 还能用。