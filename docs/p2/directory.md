# TickyOne company directory

**Directory** helps company members find active colleagues. It shows names, positions, departments and sites. It is separate from the **Employees** administration app. Company module administrators enable it explicitly.

| Requirements | Status | Implementation and evidence | Open work |
| --- | --- | --- | --- |
| A01, A03, C02, C03, E04 · Scoped directory | Verified locally | The server checks the optional module and grants, then returns only active colleagues' directory fields. SQLite tests cover a Bengali query, exclusion of pending records, cross-tenant isolation, app disablement and preservation of existing self-service permissions. | External directory sync, reporting lines and search indexing |

Enable **Directory** in a company's **Module settings**. People with a granted role at that company can search the directory by name, position, department or site. Employee codes, compensation, documents and payroll are outside the directory payload.
