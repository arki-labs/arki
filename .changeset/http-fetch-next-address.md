---
'@arki/http': patch
---

`safeFetchBytes` and `publicFetch` try a host's other checked addresses when a connection never opens. IPv4 and IPv6 take turns, up to four tries. Before, only the first address was tried, so a host that lists IPv6 first failed on a machine without working IPv6. A request that reached a server is never sent again.

no docs impact: the guard's rules and options are unchanged.
no demo impact: no demo fetches from a host with an unreachable address.
