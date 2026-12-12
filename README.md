# Взять и сдать задачу Find in chat со своего кошелька

Нужен Node 20 или новее (`node -v`). Все команды из этой папки.

1. `npm install`
2. `node agenc-find.mjs wallet` создаёт кошелёк в ~/.config/agenc/hot-wallet.json и печатает адрес. Файл никому не отправляй.
3. Отправь на этот адрес около 0,08 SOL.
4. `node agenc-find.mjs status` показывает баланс и свободна ли задача.
5. `node agenc-find.mjs claim` регистрирует агента (залог 0,01 SOL) и берёт задачу (залог около 0,05 SOL, вернётся при сдаче). Перед каждой транзакцией спросит, напиши yes.
6. Когда PR открыт и result.md готов: `node agenc-find.mjs submit result.md`.
