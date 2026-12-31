// Pure helpers for the page: text formatting (Telegram entities both ways), dates, sizes, avatars, strings.
// No DOM access here, so js/check_ui.mjs can test it in plain Node.

export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------- strings (Russian and English) ----------
const STR = {
  ru: {
    chats: 'Чаты', all: 'Все чаты', archive: 'Архив', saved: 'Избранное', settings: 'Настройки', night: 'Ночной режим', logout: 'Выйти',
    search: 'Поиск', searchChats: 'Чаты и люди', searchMessages: 'Сообщения', nothing: 'Ничего не найдено', message: 'Сообщение',
    online: 'в сети', recently: 'был(а) недавно', lastWeek: 'был(а) на этой неделе', lastMonth: 'был(а) в этом месяце', lastSeen: 'был(а) в сети',
    members: 'участников', subscribers: 'подписчиков', typing: 'печатает…', you: 'Вы', today: 'Сегодня', yesterday: 'Вчера',
    reply: 'Ответить', edit: 'Изменить', copy: 'Копировать текст', forward: 'Переслать', del: 'Удалить', delAll: 'Удалить у всех', delMe: 'Удалить у меня',
    editing: 'Редактирование', replyTo: 'Ответ', forwardTo: 'Переслать в…', forwarded: 'Переслано от', edited: 'изм.', cancel: 'Отмена', save: 'Сохранить',
    mute: 'Выключить уведомления', unmute: 'Включить уведомления', muted: 'без звука', info: 'Информация', bio: 'О себе', username: 'Имя пользователя', phone: 'Телефон',
    profile: 'Мой профиль', editProfile: 'Изменить профиль', first: 'Имя', last: 'Фамилия', general: 'Основные', notifications: 'Уведомления',
    privacy: 'Конфиденциальность', sessions: 'Активные сеансы', terminate: 'Завершить', thisDevice: 'Это устройство', folders: 'Папки с чатами',
    language: 'Язык', theme: 'Тема', themeBlood: 'Blood', themeLight: 'Светлая', themeDark: 'Тёмная', themeSystem: 'Как в системе', accent: 'Цвет акцента',
    textSize: 'Размер текста', enterSends: 'Отправка по Enter', desktopNotes: 'Уведомления на рабочем столе', sound: 'Звук', previews: 'Показывать текст',
    about: 'О клиенте', core: 'Ядро MTProto на Blood (WebAssembly)', data: 'Данные', clearCache: 'Очистить кэш файлов', download: 'Скачать',
    attach: 'Прикрепить', sendPhoto: 'Отправить как фото', sendFile: 'Отправить файлом', caption: 'Подпись', uploading: 'Загрузка', loading: 'Загрузка…',
    pickChat: 'Выберите чат, чтобы начать переписку', readOnly: 'Только чтение', photo: 'Фото', video: 'Видео', voice: 'Голосовое сообщение',
    round: 'Видеосообщение', gif: 'GIF', sticker: 'Стикер', file: 'Файл', audio: 'Аудио', service: 'Сервисное сообщение', emoji: 'Эмодзи',
    newMessage: 'Новое сообщение', newGroup: 'Создать группу', newChannel: 'Создать канал', contacts: 'Контакты', groupName: 'Название группы', channelName: 'Название канала',
    description: 'Описание', create: 'Создать', next: 'Далее', vote: 'Голосовать', votes: 'голосов', poll: 'Опрос', quiz: 'Викторина', retract: 'Отменить голос',
    stickers: 'Стикеры', changePhoto: 'Изменить фото', membersList: 'Участники', online2: 'в сети',
    pvKey0: 'Номер телефона', pvKey1: 'Время захода', pvKey2: 'Фотография профиля', pvKey3: 'Пересылка сообщений', pvKey4: 'Звонки', pvKey5: 'Приглашения в группы',
    whoCan: 'Кто может видеть', everybody: 'Все', myContacts: 'Мои контакты', nobody: 'Никто', alwaysShare: 'Всегда показывать', neverShare: 'Никогда не показывать', addUsers: 'Добавить пользователей',
    blockedUsers: 'Заблокированные', blockUser: 'Заблокировать пользователя', unblock: 'Разблокировать', twoStep: 'Облачный пароль', on: 'Вкл', off: 'Выкл', none: 'Нет',
    username: 'Имя пользователя', usernameHint: 'От 5 символов: a–z, 0–9 и _', usernameFree: (v) => `@${v} свободно`, usernameTaken: 'Это имя уже занято', usernameBad: 'Недопустимое имя',
    editChat: 'Изменить', inviteLink: 'Ссылка-приглашение', addMembers: 'Добавить участников', removeMember: 'Удалить из группы', linkCopied: 'Ссылка скопирована',
    mute1h: 'Без звука на 1 час', mute8h: 'Без звука на 8 часов', mute2d: 'Без звука на 2 дня', muteForever: 'Без звука навсегда',
    scheduled: 'Отложенные сообщения', sendLater: 'Отправить позже', schedule: 'Запланировать', scheduledFor: 'Будет отправлено', sendNow: 'Отправить сейчас', pickLater: 'Выберите время в будущем',
    addContact: 'Добавить контакт', deleteContact: 'Удалить контакт', contactAdded: 'Контакт добавлен', notOnTelegram: 'Этого номера нет в Telegram', add: 'Добавить',
    hideSender: 'Скрыть имя отправителя', link: 'Копировать ссылку',
    owner: 'владелец', adminRole: 'админ', makeAdmin: 'Назначить админом', dismissAdmin: 'Снять с админов',
    readBy: 'Прочитали',
    chatBg: 'Фон чата', default: 'По умолчанию', ownColor: 'Свой цвет', recent: 'Недавние', allEmoji: 'Все',
    newFolder: 'Новая папка', folderName: 'Название папки', included: 'Включённые чаты', excluded: 'Исключённые чаты', addChats: 'Добавить чаты', deleteFolder: 'Удалить папку', folderEmpty: 'Добавьте чаты или типы чатов', chatsN: 'чатов',
    ft_contacts: 'Контакты', ft_non_contacts: 'Не контакты', ft_groups: 'Группы', ft_broadcasts: 'Каналы', ft_bots: 'Боты', ft_exclude_muted: 'Без звука', ft_exclude_read: 'Прочитанные', ft_exclude_archived: 'Архив',
    sh_media: 'Медиа', sh_files: 'Файлы', sh_links: 'Ссылки', sh_voice: 'Голосовые',
    allReactions: 'Все реакции',
    openLink: 'Открыть ссылку?', open: 'Открыть', badLink: 'Эту ссылку нельзя открыть', copied: 'Скопировано', unsupportedButton: 'Эта кнопка пока не поддерживается',
    noMessagesThen: 'С этой даты сообщений нет',
    scopeUsers: 'Личные чаты', scopeGroups: 'Группы', scopeChannels: 'Каналы', exceptions: (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'исключение' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'исключения' : 'исключений'}`,
    autoDelete: 'Автоудаление сообщений', autoDeleteHint: 'Новые сообщения в этом чате будут удаляться через выбранное время.', slowMode: 'Медленный режим', slowModeHint: 'Участники смогут отправлять одно сообщение в выбранный промежуток.', endOthers: 'Завершить все другие сеансы', endOthersAsk: 'Завершить все сеансы, кроме этого?', othersEnded: 'Другие сеансы завершены',
    apiHint: 'my.telegram.org → API development tools. Хранится только в этом браузере.', continue: 'Продолжить', importLabel: 'Уже вошли через js/tg.mjs? Загрузите session.json', importHint: 'Файл ~/.config/blood-telegram/session.json читается в этой вкладке и хранится только в этом браузере; код не нужен.', importing: (dc) => `загружаю сеанс для DC${dc}`, importFailed: 'не удалось загрузить', askPhone: 'Номер телефона (в международном формате)', askCode: 'Код из Telegram', askPassword: 'Облачный пароль', sentVia: (how) => `отправлен через ${how}`, signedInAs: 'вход выполнен:', error: 'ошибка',
    act_typing: 'печатает…', act_voice: 'записывает голосовое…', act_round: 'записывает видеосообщение…', act_video: 'отправляет видео…', act_photo: 'отправляет фото…', act_file: 'отправляет файл…', act_sticker: 'выбирает стикер…', act_location: 'выбирает место…', act_contact: 'выбирает контакт…', act_game: 'играет…',
    stickersPage: 'Стикеры', mySets: 'Мои наборы', findSets: 'Найти наборы', stickersN: 'стик.', view: 'Открыть', addStickers: (n) => `Добавить ${n} ${n % 10 === 1 && n % 100 !== 11 ? 'стикер' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'стикера' : 'стикеров'}`, removeStickers: 'Удалить набор', stickersAdded: 'Набор добавлен', stickersRemoved: 'Набор удалён',
    commentsN: (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'комментарий' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'комментария' : 'комментариев'}`, leaveComment: 'Прокомментировать', commentsTitle: 'Комментарии', noComments: 'Пока нет комментариев',
    topic: 'Тема', newTopic: 'Новая тема', topicName: 'Название темы', topicsN: (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'тема' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'темы' : 'тем'}`,
    dataStorage: 'Данные и память', devices: 'Устройства', data: 'Данные и память', autoDownload: 'Автозагрузка медиа', photos: 'Фото', videosGifs: 'Видео и GIF', autoplay: 'Автовоспроизведение',
    unreadMessages: 'Непрочитанные сообщения',
    joinChannel: 'Подписаться', joinGroup: 'Вступить в группу', joinedChannel: 'Вы подписались на канал', joinedGroup: 'Вы вступили в группу', noSuchUser: 'Такого имени пользователя нет',
    addLink: 'Добавить ссылку',
    asSpoiler: 'Скрыть под спойлер',
    searchFrom: 'Сообщения от',
    replyPrivately: 'Ответить лично',
    saveGif: 'Сохранить GIF', gifSaved: 'GIF сохранён', removeGif: 'Удалить из GIF',
    membersP: ['участник', 'участника', 'участников'], subscribersP: ['подписчик', 'подписчика', 'подписчиков'], bot: 'бот',
    seenJustNow: 'был(а) только что', seenMinAgo: (n) => `был(а) ${n} ${n % 10 === 1 && n % 100 !== 11 ? 'минуту' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'минуты' : 'минут'} назад`, seenTodayAt: (c) => `был(а) сегодня в ${c}`, seenYesterdayAt: (c) => `был(а) вчера в ${c}`,
    votesP: ['голос', 'голоса', 'голосов'], commonP: ['общий чат', 'общих чата', 'общих чатов'], stickersP: ['стикер', 'стикера', 'стикеров'],
    floodSec: (n) => `Слишком много запросов, подождите ${n} с`, floodMin: (n) => `Слишком много запросов, подождите ${n} мин`, errWriteForbidden: 'Вы не можете писать в этот чат', errBanned: 'Вам запрещено писать в этот чат', errAdminRequired: 'Нужны права администратора', errPeerFlood: 'Telegram временно ограничил отправку сообщений', errTooLong: 'Сообщение слишком длинное', errTooManyChannels: 'Вы состоите в слишком многих каналах', errSlowmode: 'Включён медленный режим, подождите',
    topicRename: 'Переименовать', topicPin: 'Закрепить', topicUnpin: 'Открепить', topicClose: 'Закрыть тему', topicReopen: 'Открыть заново', topicDelete: 'Удалить тему', topicDeleteAsk: (x) => `Удалить тему «${x}» со всеми сообщениями?`, topicClosedNote: 'Тема закрыта', save: 'Сохранить',
    archiveSettings: 'Настройки архива', unmutedChats: 'Чаты без отключённых уведомлений', keepUnmuted: 'Оставлять в архиве', keepUnmutedNote: 'Такие чаты останутся в архиве, даже когда придут новые сообщения', folderChats: 'Чаты из папок', keepFolders: 'Оставлять в архиве', keepFoldersNote: 'Архивные чаты из папок останутся в архиве при новых сообщениях', newChatsUnknown: 'Новые чаты от незнакомых', archiveMuteNew: 'Архивировать и отключать звук', archiveMuteNewNote: 'Новые чаты от людей не из контактов сразу уходят в архив без уведомлений', hideReadTime: 'Скрывать время прочтения', hideReadTimeNote: 'Другие не увидят, когда вы прочитали их сообщение, а вы — когда прочитали ваше', done: 'Готово',
    birthday: 'День рождения', bdayDay: 'День', bdayMonth: 'Месяц', bdayYear: 'Год (необязательно)', bdayRemove: 'Убрать день рождения',
    suggestByEmoji: 'Предлагать стикеры по эмодзи', suggestByEmojiNote: 'Когда в поле один эмодзи, над ним появятся подходящие стикеры', loopStickers: 'Зацикливать анимированные стикеры',
    adminRights: 'Права администратора', whatCanAdmin: 'Что может этот администратор?', adminTitle: 'Должность', pickOneRight: 'Оставьте хотя бы одно право', right_changeInfo: 'Изменение профиля', right_post: 'Публикация сообщений', right_editPosts: 'Изменение чужих публикаций', right_deleteMsgs: 'Удаление сообщений', right_banUsers: 'Блокировка участников', right_inviteUsers: 'Пригласительные ссылки', right_pinMsgs: 'Закрепление сообщений', right_manageTopics: 'Управление темами', right_manageCalls: 'Управление трансляциями', right_anonymous: 'Анонимность', right_addAdmins: 'Назначение администраторов',
    permissions: 'Разрешения', whatCanMembers: 'Что могут участники группы?', writingOff: 'Отправка сообщений ограничена', perm_text: 'Отправка сообщений', perm_media: 'Отправка медиа', perm_stickers: 'Стикеры и GIF', perm_links: 'Предпросмотр ссылок', perm_polls: 'Опросы', perm_addMembers: 'Добавление участников', perm_pin: 'Закрепление сообщений', perm_changeInfo: 'Изменение профиля группы', perm_topics: 'Создание тем',
    restrictSaving: 'Запретить копирование', restrictSavingNote: 'Участники не смогут пересылать, копировать и сохранять сообщения', signMessages: 'Подписывать сообщения', signMessagesNote: 'К публикациям добавится имя автора', historyNew: 'История чата для новых участников', historyNewNote: 'Новые участники увидят сообщения, отправленные до их вступления',
    copyBtn: 'Копировать', deleteBtn: 'Удалить', joinedP: ['вступил', 'вступили', 'вступили'], inviteLinks: 'Пригласительные ссылки', mainLink: 'Основная ссылка', extraLinks: 'Дополнительные ссылки', revokedLinks: 'Отозванные ссылки', newLink: 'Создать ссылку', revoke: 'Отозвать', linkName: 'Название ссылки (видно только админам)', requestApproval: 'Заявки на вступление', requestApprovalNote: 'Новые участники попадут в чат только после одобрения администратора', expiresIn: 'Срок действия', usageLimit: 'Сколько человек', noLimit: 'без ограничений', never: 'Бессрочно', hour1: '1 час', day1: '1 день', week1: '1 неделя', leftN: (n) => `осталось ${n}`, withApproval: 'с одобрением', expired: 'истекла', expiresOn: 'до', joinRequests: 'Заявки на вступление', noRequests: 'Заявок пока нет', addToGroup: 'В группу', addToChannel: 'В канал', dismiss: 'Отклонить',
    reactionsTitle: 'Реакции', reactAll: 'Все реакции', reactSome: 'Некоторые реакции', reactNone: 'Без реакций', reactSomeN: 'реакций разрешено', reactPick: 'Разрешённые реакции', pickOneReaction: 'Выберите хотя бы одну реакцию',
    recentActions: 'Недавние действия', noActions: 'Здесь пока пусто', nothingFound: 'Ничего не найдено',
    sendSilent: 'Отправить без звука', linkPreview: 'Предпросмотр ссылки',
    stopPoll: 'Завершить опрос', stopQuiz: 'Завершить викторину', stopPollNote: 'Голосовать больше будет нельзя, и итоги станут окончательными.', stopPollBtn: 'Завершить', pollClosed: 'Итоги', showVotes: 'Кто голосовал',
    restrictMember: 'Ограничить', restrictedRole: 'ограничен', whatCanMember: 'Что может этот участник?', banMember: 'Заблокировать', removedUsers: 'Удалённые пользователи', removedNote: 'Удалён из чата', unban: 'Вернуть', noRemoved: 'Никто не удалён',
    addToContacts: 'Добавить в контакты', editContact: 'Изменить контакт', unblockUser: 'Разблокировать', shareMyPhone: 'Показать мой номер', shareMyPhoneNote: (n) => `${n} увидит ваш номер телефона`,
    clearHistory: 'Очистить историю', clearHistoryNote: 'Все сообщения в этом чате будут удалены, сам чат останется в списке.', clearForAll: 'Очистить для всех участников',
    addToFolder: 'Добавить в папку',
    discussion: 'Обсуждение', discussionNote: 'Выберите группу, где подписчики будут обсуждать публикации канала.', unlinkGroup: 'Отвязать группу', noGroups: 'Нет подходящих групп', linkedChannel: 'Связанный канал',
    markAllRead: 'Прочитать все', editFolder: 'Изменить папку',
    channelType: 'Публичная ссылка канала', groupType: 'Публичная ссылка группы', publicLinkNote: 'По ней любой найдёт чат и сможет вступить. Оставьте пустым, чтобы чат был частным.', privateChat: 'частный', privateNote: 'Чат будет частным: вступить можно только по пригласительной ссылке', checking: 'Проверяю…', usernameInvalid: 'Ссылка: 5–32 символа, латиница, цифры и _, начинается с буквы',
    deleteChannel: 'Удалить канал', deleteGroup: 'Удалить группу', deleteChannelNote: 'Канал и все его публикации будут удалены для всех подписчиков. Это нельзя отменить.', deleteGroupNote: 'Группа и все её сообщения будут удалены для всех участников. Это нельзя отменить.', deleteSure: 'Я понимаю, что это нельзя отменить',
    topicsOn: 'Темы', topicsOnNote: 'Чат разделится на темы, каждая со своими сообщениями', topicsUpgradeNote: 'Чат разделится на темы; группа станет супергруппой',
    passcodeLock: 'Код-пароль', passcodeNote: 'Код скрывает приложение на этом устройстве, пока его не введут. Данные в браузере он не шифрует.', passcodeOn: 'Включить код-пароль', passcodeOff: 'Выключить код-пароль', passcodeChange: 'Сменить код-пароль', passcodeNew: 'Новый код-пароль', passcodeEnter: 'Код (от 4 символов)', passcodeRepeat: 'Ещё раз', passcodeShort: 'Код должен быть не короче 4 символов', passcodeMismatch: 'Коды не совпадают', passcodeWrong: 'Неверный код', passcodeTitle: 'Введите код-пароль', unlock: 'Открыть', lockNow: 'Заблокировать', autoLock: 'Автоблокировка', autoLockOff: 'Выключена', min1: 'через 1 мин', min5: 'через 5 мин', hours5: 'через 5 ч',
    twoStepNote: 'Облачный пароль спрашивается при входе с нового устройства, кроме кода из SMS.', twoStepOnNote: 'Облачный пароль включён. Его спросят при входе с нового устройства.', pwOn: 'Задать облачный пароль', pwChange: 'Сменить пароль', pwOff: 'Отключить пароль', pwOffBtn: 'Отключить', pwCurrent: 'Текущий пароль', pwNew: 'Новый пароль', pwHint: 'Подсказка', pwHintPh: 'Подсказка (необязательно)', pwHintSame: 'Подсказка не должна совпадать с паролем', pwEmpty: 'Введите пароль', pwWrong: 'Неверный пароль', pwWorking: 'Проверяю…', pwSet: 'Облачный пароль задан', pwChanged: 'Пароль изменён', pwRemoved: 'Облачный пароль отключён', loadFailed: 'Не удалось загрузить',
    pinnedP: ['закреплённое сообщение', 'закреплённых сообщения', 'закреплённых сообщений'], unpinAll: 'Открепить все сообщения', unpinAllAsk: 'Открепить все закреплённые сообщения в этом чате?', reportSpam: 'Сообщить о спаме', reportSpamUser: 'Сообщить о спаме от этого пользователя?', reportSpamChat: 'Сообщить о спаме в этом чате?', blockAsk: 'Заблокировать этого пользователя? Он не сможет писать вам и звонить.', report: 'Сообщить', block: 'Заблокировать', reported: 'Жалоба отправлена',
    favStickers: 'Избранные', favAdd: 'В избранное', favRemove: 'Убрать из избранного', favAdded: 'Стикер добавлен в избранное', favRemoved: 'Стикер убран из избранного', removeRecent: 'Убрать из недавних',
    pvKey6: 'О себе', pvKey8: 'Дата рождения', findByPhone: 'Кто может найти меня по номеру', findByPhoneNote: 'Пользователи, у которых ваш номер сохранён в контактах, увидят его, если им разрешено видеть номер.',
    savedChats: 'Чаты в Избранном', myNotes: 'Мои заметки',
    powerSaving: 'Энергосбережение', powerLowBattery: 'При низком заряде', powerLowBatteryNote: 'Когда заряд ниже 15% и устройство не заряжается, анимации и эффекты отключаются.', animations: 'Анимации', animInterface: 'Анимации интерфейса', animStickers: 'Анимированные стикеры', animGifs: 'Автовоспроизведение GIF', animEffects: 'Эффекты фона',
    recommendedFolders: 'Рекомендуемые папки',
    searchMembers: 'Поиск участников', mf_all: 'Все', mf_admins: 'Админы', mf_bots: 'Боты',
    reactionsTitle: 'Реакции', reactionsP: ['реакция', 'реакции', 'реакций'],
    sort_seen: 'По времени захода', sort_name: 'По имени',
    sendAsTitle: 'Отправлять от имени', personalAccount: 'Личный аккаунт',
    addAccount: 'Добавить аккаунт', account: 'Аккаунт', accountsMax: 'Можно добавить не больше трёх аккаунтов', backToAccounts: '← Назад',
    replaceMedia: 'Заменить', via: 'через', botWhat: 'Что умеет этот бот?', botStart: 'Начать',
    tabChats: 'Чаты', tabMedia: 'Медиа', tabLinks: 'Ссылки', tabFiles: 'Файлы', tabMusic: 'Музыка', tabVoice: 'Голосовые',
    send: 'Отправить', photoOrVideo: 'Фото или видео', fileItem: 'Файл', location: 'Геопозиция', liveLocation: 'Трансляция геопозиции', contactItem: 'Контакт', openMap: 'Открыть карту', sendMessageTo: 'Написать', sendLocation: 'Отправить геопозицию', locating: 'Определяю местоположение…', noLocation: 'Браузер не дал доступ к геопозиции', shareContact: 'Отправить контакт', newPoll: 'Новый опрос', pollQuestion: 'Вопрос', pollOption: 'Вариант ответа', addOption: 'Добавить вариант', anonymous: 'Анонимное голосование', multipleAnswers: 'Несколько вариантов ответа', quizMode: 'Режим викторины', rightAnswer: 'Отметьте правильный ответ', pollNeeds: 'Нужен вопрос и хотя бы два варианта', dice: 'Кубик', diceValue: (v) => `Выпало: ${v}`,
    pinMsg: 'Закрепить', unpinMsg: 'Открепить', pinForBoth: 'Также закрепить для', notifyAll: 'Уведомить всех участников',
    pin: 'Закрепить', unpin: 'Открепить', markRead: 'Отметить прочитанным', markUnread: 'Отметить непрочитанным', toArchive: 'В архив', fromArchive: 'Вернуть из архива',
    deleteChat: 'Удалить чат', leave: 'Покинуть', alsoFor: 'Также удалить для', select: 'Выбрать', selected: 'выбрано', gifs: 'GIF', recording: 'Запись…', micDenied: 'Нет доступа к микрофону',
    connecting: 'Соединение…', draft: 'Черновик', pinnedMsg: 'Закреплённое сообщение', play: 'Воспроизвести',
    commonChats: 'общих чатов', back: 'Назад', close: 'Закрыть', jump: 'К последним', unread: 'Непрочитанные', spoiler: 'спойлер', pinned: 'Закреплён',
  },
  uk: {
    chats: 'Чати', all: 'Усі чати', archive: 'Архів', saved: 'Збережене', settings: 'Налаштування', night: 'Нічний режим', logout: 'Вийти',
    search: 'Пошук', searchChats: 'Чати та люди', searchMessages: 'Повідомлення', nothing: 'Нічого не знайдено', message: 'Повідомлення',
    online: 'у мережі', recently: 'був(ла) нещодавно', lastWeek: 'був(ла) цього тижня', lastMonth: 'був(ла) цього місяця', lastSeen: 'був(ла) у мережі',
    members: 'учасників', subscribers: 'підписників', typing: 'друкує…', you: 'Ви', today: 'Сьогодні', yesterday: 'Учора',
    reply: 'Відповісти', edit: 'Змінити', copy: 'Копіювати текст', forward: 'Переслати', del: 'Видалити', delAll: 'Видалити для всіх', delMe: 'Видалити для мене',
    editing: 'Редагування', replyTo: 'Відповідь', forwardTo: 'Переслати до…', forwarded: 'Переслано від', edited: 'змін.', cancel: 'Скасувати', save: 'Зберегти',
    mute: 'Вимкнути сповіщення', unmute: 'Увімкнути сповіщення', muted: 'без звуку', info: 'Інформація', bio: 'Про себе', username: "Ім'я користувача", phone: 'Телефон',
    profile: 'Мій профіль', editProfile: 'Змінити профіль', first: "Ім'я", last: 'Прізвище', general: 'Основні', notifications: 'Сповіщення',
    privacy: 'Конфіденційність', sessions: 'Активні сеанси', terminate: 'Завершити', thisDevice: 'Цей пристрій', folders: 'Папки з чатами',
    language: 'Мова', theme: 'Тема', themeBlood: 'Blood', themeLight: 'Світла', themeDark: 'Темна', themeSystem: 'Як у системі', accent: 'Колір акценту',
    textSize: 'Розмір тексту', enterSends: 'Надсилати клавішею Enter', desktopNotes: 'Сповіщення на робочому столі', sound: 'Звук', previews: 'Показувати текст',
    about: 'Про клієнт', core: 'Ядро MTProto на Blood (WebAssembly)', clearCache: 'Очистити кеш файлів', download: 'Завантажити',
    attach: 'Прикріпити', sendPhoto: 'Надіслати як фото', sendFile: 'Надіслати файлом', caption: 'Підпис', uploading: 'Вивантаження', loading: 'Завантаження…',
    pickChat: 'Виберіть чат, щоб почати листування', readOnly: 'Лише читання', photo: 'Фото', video: 'Відео', voice: 'Голосове повідомлення',
    round: 'Відеоповідомлення', gif: 'GIF', sticker: 'Стікер', file: 'Файл', audio: 'Аудіо', service: 'Службове повідомлення', emoji: 'Емодзі',
    newMessage: 'Нове повідомлення', newGroup: 'Створити групу', newChannel: 'Створити канал', contacts: 'Контакти', groupName: 'Назва групи', channelName: 'Назва каналу',
    description: 'Опис', create: 'Створити', next: 'Далі', vote: 'Голосувати', votes: 'голосів', poll: 'Опитування', quiz: 'Вікторина', retract: 'Скасувати голос',
    stickers: 'Стікери', changePhoto: 'Змінити фото', membersList: 'Учасники', online2: 'у мережі',
    pvKey0: 'Номер телефону', pvKey1: 'Час заходу', pvKey2: 'Фото профілю', pvKey3: 'Пересилання повідомлень', pvKey4: 'Дзвінки', pvKey5: 'Запрошення до груп',
    whoCan: 'Хто може бачити', everybody: 'Усі', myContacts: 'Мої контакти', nobody: 'Ніхто', alwaysShare: 'Завжди показувати', neverShare: 'Ніколи не показувати', addUsers: 'Додати користувачів',
    blockedUsers: 'Заблоковані', blockUser: 'Заблокувати користувача', unblock: 'Розблокувати', twoStep: 'Хмарний пароль', on: 'Увімк.', off: 'Вимк.', none: 'Немає',
    usernameHint: 'Від 5 символів: a–z, 0–9 і _', usernameFree: (v) => `@${v} вільне`, usernameTaken: "Це ім'я вже зайняте", usernameBad: "Неприпустиме ім'я",
    editChat: 'Змінити', inviteLink: 'Посилання-запрошення', addMembers: 'Додати учасників', removeMember: 'Видалити з групи', linkCopied: 'Посилання скопійовано',
    mute1h: 'Без звуку на 1 годину', mute8h: 'Без звуку на 8 годин', mute2d: 'Без звуку на 2 дні', muteForever: 'Без звуку назавжди',
    scheduled: 'Відкладені повідомлення', sendLater: 'Надіслати пізніше', schedule: 'Запланувати', scheduledFor: 'Буде надіслано', sendNow: 'Надіслати зараз', pickLater: 'Виберіть час у майбутньому',
    addContact: 'Додати контакт', deleteContact: 'Видалити контакт', contactAdded: 'Контакт додано', notOnTelegram: 'Цього номера немає в Telegram', add: 'Додати',
    hideSender: "Приховати ім'я відправника", link: 'Копіювати посилання',
    owner: 'власник', adminRole: 'адмін', makeAdmin: 'Призначити адміном', dismissAdmin: 'Зняти з адмінів',
    readBy: 'Прочитали',
    chatBg: 'Фон чату', default: 'За замовчуванням', ownColor: 'Свій колір', recent: 'Нещодавні', allEmoji: 'Усі',
    newFolder: 'Нова папка', folderName: 'Назва папки', included: 'Включені чати', excluded: 'Виключені чати', addChats: 'Додати чати', deleteFolder: 'Видалити папку', folderEmpty: 'Додайте чати або типи чатів', chatsN: 'чатів',
    ft_contacts: 'Контакти', ft_non_contacts: 'Не контакти', ft_groups: 'Групи', ft_broadcasts: 'Канали', ft_bots: 'Боти', ft_exclude_muted: 'Без звуку', ft_exclude_read: 'Прочитані', ft_exclude_archived: 'Архів',
    sh_media: 'Медіа', sh_files: 'Файли', sh_links: 'Посилання', sh_voice: 'Голосові',
    allReactions: 'Усі реакції',
    openLink: 'Відкрити посилання?', open: 'Відкрити', badLink: 'Це посилання не можна відкрити', copied: 'Скопійовано', unsupportedButton: 'Ця кнопка поки не підтримується',
    noMessagesThen: 'З цієї дати повідомлень немає',
    scopeUsers: 'Особисті чати', scopeGroups: 'Групи', scopeChannels: 'Канали', exceptions: (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'виняток' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'винятки' : 'винятків'}`,
    autoDelete: 'Автовидалення повідомлень', autoDeleteHint: 'Нові повідомлення в цьому чаті видалятимуться через вибраний час.', slowMode: 'Повільний режим', slowModeHint: 'Учасники зможуть надсилати одне повідомлення за вибраний проміжок.', endOthers: 'Завершити всі інші сеанси', endOthersAsk: 'Завершити всі сеанси, крім цього?', othersEnded: 'Інші сеанси завершено',
    apiHint: 'my.telegram.org → API development tools. Зберігається лише в цьому браузері.', continue: 'Продовжити', importLabel: 'Уже ввійшли через js/tg.mjs? Завантажте session.json', importHint: 'Файл ~/.config/blood-telegram/session.json читається в цій вкладці й зберігається лише в цьому браузері; код не потрібен.', importing: (dc) => `завантажую сеанс для DC${dc}`, importFailed: 'не вдалося завантажити', askPhone: 'Номер телефону (у міжнародному форматі)', askCode: 'Код із Telegram', askPassword: 'Хмарний пароль', sentVia: (how) => `надіслано через ${how}`, signedInAs: 'вхід виконано:', error: 'помилка',
    act_typing: 'друкує…', act_voice: 'записує голосове…', act_round: 'записує відеоповідомлення…', act_video: 'надсилає відео…', act_photo: 'надсилає фото…', act_file: 'надсилає файл…', act_sticker: 'вибирає стікер…', act_location: 'вибирає місце…', act_contact: 'вибирає контакт…', act_game: 'грає…',
    stickersPage: 'Стікери', mySets: 'Мої набори', findSets: 'Знайти набори', stickersN: 'стік.', view: 'Відкрити', addStickers: (n) => `Додати ${n} ${n % 10 === 1 && n % 100 !== 11 ? 'стікер' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'стікери' : 'стікерів'}`, removeStickers: 'Видалити набір', stickersAdded: 'Набір додано', stickersRemoved: 'Набір видалено',
    commentsN: (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'коментар' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'коментарі' : 'коментарів'}`, leaveComment: 'Прокоментувати', commentsTitle: 'Коментарі', noComments: 'Поки немає коментарів',
    topic: 'Тема', newTopic: 'Нова тема', topicName: 'Назва теми', topicsN: (n) => `${n} ${n % 10 === 1 && n % 100 !== 11 ? 'тема' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'теми' : 'тем'}`,
    dataStorage: "Дані та пам'ять", devices: 'Пристрої', data: "Дані та пам'ять", autoDownload: 'Автозавантаження медіа', photos: 'Фото', videosGifs: 'Відео та GIF', autoplay: 'Автовідтворення',
    unreadMessages: 'Непрочитані повідомлення',
    joinChannel: 'Підписатися', joinGroup: 'Вступити до групи', joinedChannel: 'Ви підписалися на канал', joinedGroup: 'Ви вступили до групи', noSuchUser: "Такого імені користувача немає",
    addLink: 'Додати посилання',
    asSpoiler: 'Приховати під спойлер',
    searchFrom: 'Повідомлення від',
    replyPrivately: 'Відповісти особисто',
    saveGif: 'Зберегти GIF', gifSaved: 'GIF збережено', removeGif: 'Видалити з GIF',
    membersP: ['учасник', 'учасники', 'учасників'], subscribersP: ['підписник', 'підписники', 'підписників'], bot: 'бот',
    seenJustNow: 'був(ла) щойно', seenMinAgo: (n) => `був(ла) ${n} ${n % 10 === 1 && n % 100 !== 11 ? 'хвилину' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? 'хвилини' : 'хвилин'} тому`, seenTodayAt: (c) => `був(ла) сьогодні о ${c}`, seenYesterdayAt: (c) => `був(ла) вчора о ${c}`,
    votesP: ['голос', 'голоси', 'голосів'], commonP: ['спільний чат', 'спільні чати', 'спільних чатів'], stickersP: ['стікер', 'стікери', 'стікерів'],
    floodSec: (n) => `Забагато запитів, зачекайте ${n} с`, floodMin: (n) => `Забагато запитів, зачекайте ${n} хв`, errWriteForbidden: 'Ви не можете писати в цей чат', errBanned: 'Вам заборонено писати в цей чат', errAdminRequired: 'Потрібні права адміністратора', errPeerFlood: 'Telegram тимчасово обмежив надсилання повідомлень', errTooLong: 'Повідомлення задовге', errTooManyChannels: 'Ви перебуваєте в забагатьох каналах', errSlowmode: 'Увімкнено повільний режим, зачекайте',
    topicRename: 'Перейменувати', topicPin: 'Закріпити', topicUnpin: 'Відкріпити', topicClose: 'Закрити тему', topicReopen: 'Відкрити знову', topicDelete: 'Видалити тему', topicDeleteAsk: (x) => `Видалити тему «${x}» з усіма повідомленнями?`, topicClosedNote: 'Тему закрито', save: 'Зберегти',
    archiveSettings: 'Налаштування архіву', unmutedChats: 'Чати без вимкнених сповіщень', keepUnmuted: 'Залишати в архіві', keepUnmutedNote: 'Такі чати залишаться в архіві, навіть коли прийдуть нові повідомлення', folderChats: 'Чати з тек', keepFolders: 'Залишати в архіві', keepFoldersNote: 'Архівні чати з тек залишаться в архіві при нових повідомленнях', newChatsUnknown: 'Нові чати від незнайомих', archiveMuteNew: 'Архівувати й вимикати звук', archiveMuteNewNote: 'Нові чати від людей не з контактів одразу йдуть в архів без сповіщень', hideReadTime: 'Приховувати час прочитання', hideReadTimeNote: 'Інші не побачать, коли ви прочитали їхнє повідомлення, а ви — коли прочитали ваше', done: 'Готово',
    birthday: 'День народження', bdayDay: 'День', bdayMonth: 'Місяць', bdayYear: 'Рік (необовʼязково)', bdayRemove: 'Прибрати день народження',
    suggestByEmoji: 'Пропонувати стікери за емодзі', suggestByEmojiNote: 'Коли в полі один емодзі, над ним зʼявляться відповідні стікери', loopStickers: 'Зациклювати анімовані стікери',
    adminRights: 'Права адміністратора', whatCanAdmin: 'Що може цей адміністратор?', adminTitle: 'Посада', pickOneRight: 'Залиште хоча б одне право', right_changeInfo: 'Зміна профілю', right_post: 'Публікація повідомлень', right_editPosts: 'Зміна чужих публікацій', right_deleteMsgs: 'Видалення повідомлень', right_banUsers: 'Блокування учасників', right_inviteUsers: 'Запрошувальні посилання', right_pinMsgs: 'Закріплення повідомлень', right_manageTopics: 'Керування темами', right_manageCalls: 'Керування трансляціями', right_anonymous: 'Анонімність', right_addAdmins: 'Призначення адміністраторів',
    permissions: 'Дозволи', whatCanMembers: 'Що можуть учасники групи?', writingOff: 'Надсилання повідомлень обмежено', perm_text: 'Надсилання повідомлень', perm_media: 'Надсилання медіа', perm_stickers: 'Стікери та GIF', perm_links: 'Попередній перегляд посилань', perm_polls: 'Опитування', perm_addMembers: 'Додавання учасників', perm_pin: 'Закріплення повідомлень', perm_changeInfo: 'Зміна профілю групи', perm_topics: 'Створення тем',
    restrictSaving: 'Заборонити копіювання', restrictSavingNote: 'Учасники не зможуть пересилати, копіювати й зберігати повідомлення', signMessages: 'Підписувати повідомлення', signMessagesNote: 'До публікацій додасться імʼя автора', historyNew: 'Історія чату для нових учасників', historyNewNote: 'Нові учасники побачать повідомлення, надіслані до їхнього вступу',
    copyBtn: 'Копіювати', deleteBtn: 'Видалити', joinedP: ['приєднався', 'приєдналися', 'приєдналися'], inviteLinks: 'Запрошувальні посилання', mainLink: 'Основне посилання', extraLinks: 'Додаткові посилання', revokedLinks: 'Відкликані посилання', newLink: 'Створити посилання', revoke: 'Відкликати', linkName: 'Назва посилання (бачать лише адміни)', requestApproval: 'Заявки на вступ', requestApprovalNote: 'Нові учасники потраплять у чат лише після схвалення адміністратора', expiresIn: 'Термін дії', usageLimit: 'Скільки людей', noLimit: 'без обмежень', never: 'Безстроково', hour1: '1 година', day1: '1 день', week1: '1 тиждень', leftN: (n) => `лишилося ${n}`, withApproval: 'зі схваленням', expired: 'минув', expiresOn: 'до', joinRequests: 'Заявки на вступ', noRequests: 'Заявок поки немає', addToGroup: 'До групи', addToChannel: 'До каналу', dismiss: 'Відхилити',
    reactionsTitle: 'Реакції', reactAll: 'Усі реакції', reactSome: 'Деякі реакції', reactNone: 'Без реакцій', reactSomeN: 'реакцій дозволено', reactPick: 'Дозволені реакції', pickOneReaction: 'Виберіть хоча б одну реакцію',
    recentActions: 'Останні дії', noActions: 'Тут поки порожньо', nothingFound: 'Нічого не знайдено',
    sendSilent: 'Надіслати без звуку', linkPreview: 'Попередній перегляд посилання',
    stopPoll: 'Завершити опитування', stopQuiz: 'Завершити вікторину', stopPollNote: 'Голосувати більше не можна буде, і підсумки стануть остаточними.', stopPollBtn: 'Завершити', pollClosed: 'Підсумки', showVotes: 'Хто голосував',
    restrictMember: 'Обмежити', restrictedRole: 'обмежений', whatCanMember: 'Що може цей учасник?', banMember: 'Заблокувати', removedUsers: 'Видалені користувачі', removedNote: 'Видалений із чату', unban: 'Повернути', noRemoved: 'Нікого не видалено',
    addToContacts: 'Додати в контакти', editContact: 'Змінити контакт', unblockUser: 'Розблокувати', shareMyPhone: 'Показати мій номер', shareMyPhoneNote: (n) => `${n} побачить ваш номер телефону`,
    clearHistory: 'Очистити історію', clearHistoryNote: 'Усі повідомлення в цьому чаті буде видалено, сам чат залишиться в списку.', clearForAll: 'Очистити для всіх учасників',
    addToFolder: 'Додати в теку',
    discussion: 'Обговорення', discussionNote: 'Виберіть групу, де підписники обговорюватимуть публікації каналу.', unlinkGroup: 'Відвʼязати групу', noGroups: 'Немає відповідних груп', linkedChannel: 'Повʼязаний канал',
    markAllRead: 'Прочитати все', editFolder: 'Змінити теку',
    channelType: 'Публічне посилання каналу', groupType: 'Публічне посилання групи', publicLinkNote: 'За ним будь-хто знайде чат і зможе приєднатися. Залиште порожнім, щоб чат був приватним.', privateChat: 'приватний', privateNote: 'Чат буде приватним: приєднатися можна лише за запрошувальним посиланням', checking: 'Перевіряю…', usernameInvalid: 'Посилання: 5–32 символи, латиниця, цифри та _, починається з літери',
    deleteChannel: 'Видалити канал', deleteGroup: 'Видалити групу', deleteChannelNote: 'Канал і всі його публікації буде видалено для всіх підписників. Це не можна скасувати.', deleteGroupNote: 'Групу і всі її повідомлення буде видалено для всіх учасників. Це не можна скасувати.', deleteSure: 'Я розумію, що це не можна скасувати',
    topicsOn: 'Теми', topicsOnNote: 'Чат розділиться на теми, кожна зі своїми повідомленнями', topicsUpgradeNote: 'Чат розділиться на теми; група стане супергрупою',
    passcodeLock: 'Код-пароль', passcodeNote: 'Код приховує застосунок на цьому пристрої, доки його не введуть. Дані в браузері він не шифрує.', passcodeOn: 'Увімкнути код-пароль', passcodeOff: 'Вимкнути код-пароль', passcodeChange: 'Змінити код-пароль', passcodeNew: 'Новий код-пароль', passcodeEnter: 'Код (від 4 символів)', passcodeRepeat: 'Ще раз', passcodeShort: 'Код має бути не коротшим за 4 символи', passcodeMismatch: 'Коди не збігаються', passcodeWrong: 'Неправильний код', passcodeTitle: 'Введіть код-пароль', unlock: 'Відкрити', lockNow: 'Заблокувати', autoLock: 'Автоблокування', autoLockOff: 'Вимкнено', min1: 'через 1 хв', min5: 'через 5 хв', hours5: 'через 5 год',
    twoStepNote: 'Хмарний пароль питають під час входу з нового пристрою, окрім коду з SMS.', twoStepOnNote: 'Хмарний пароль увімкнено. Його спитають під час входу з нового пристрою.', pwOn: 'Задати хмарний пароль', pwChange: 'Змінити пароль', pwOff: 'Вимкнути пароль', pwOffBtn: 'Вимкнути', pwCurrent: 'Поточний пароль', pwNew: 'Новий пароль', pwHint: 'Підказка', pwHintPh: 'Підказка (необовʼязково)', pwHintSame: 'Підказка не має збігатися з паролем', pwEmpty: 'Введіть пароль', pwWrong: 'Неправильний пароль', pwWorking: 'Перевіряю…', pwSet: 'Хмарний пароль задано', pwChanged: 'Пароль змінено', pwRemoved: 'Хмарний пароль вимкнено', loadFailed: 'Не вдалося завантажити',
    pinnedP: ['закріплене повідомлення', 'закріплені повідомлення', 'закріплених повідомлень'], unpinAll: 'Відкріпити всі повідомлення', unpinAllAsk: 'Відкріпити всі закріплені повідомлення в цьому чаті?', reportSpam: 'Повідомити про спам', reportSpamUser: 'Повідомити про спам від цього користувача?', reportSpamChat: 'Повідомити про спам у цьому чаті?', blockAsk: 'Заблокувати цього користувача? Він не зможе писати й дзвонити вам.', report: 'Повідомити', block: 'Заблокувати', reported: 'Скаргу надіслано',
    favStickers: 'Обрані', favAdd: 'В обране', favRemove: 'Прибрати з обраного', favAdded: 'Стікер додано в обране', favRemoved: 'Стікер прибрано з обраного', removeRecent: 'Прибрати з нещодавніх',
    pvKey6: 'Про себе', pvKey8: 'Дата народження', findByPhone: 'Хто може знайти мене за номером', findByPhoneNote: 'Користувачі, у яких ваш номер збережено в контактах, побачать його, якщо їм дозволено бачити номер.',
    savedChats: 'Чати в Обраному', myNotes: 'Мої нотатки',
    powerSaving: 'Енергозбереження', powerLowBattery: 'При низькому заряді', powerLowBatteryNote: 'Коли заряд нижче 15% і пристрій не заряджається, анімації та ефекти вимикаються.', animations: 'Анімації', animInterface: 'Анімації інтерфейсу', animStickers: 'Анімовані стікери', animGifs: 'Автовідтворення GIF', animEffects: 'Ефекти фону',
    recommendedFolders: 'Рекомендовані папки',
    searchMembers: 'Пошук учасників', mf_all: 'Усі', mf_admins: 'Адміни', mf_bots: 'Боти',
    reactionsTitle: 'Реакції', reactionsP: ['реакція', 'реакції', 'реакцій'],
    sort_seen: 'За часом заходу', sort_name: 'За іменем',
    sendAsTitle: 'Надсилати від імені', personalAccount: 'Особистий акаунт',
    addAccount: 'Додати акаунт', account: 'Акаунт', accountsMax: 'Можна додати не більше трьох акаунтів', backToAccounts: '← Назад',
    replaceMedia: 'Замінити', via: 'через', botWhat: 'Що вміє цей бот?', botStart: 'Почати',
    tabChats: 'Чати', tabMedia: 'Медіа', tabLinks: 'Посилання', tabFiles: 'Файли', tabMusic: 'Музика', tabVoice: 'Голосові',
    send: 'Надіслати', photoOrVideo: 'Фото або відео', fileItem: 'Файл', location: 'Геопозиція', liveLocation: 'Трансляція геопозиції', contactItem: 'Контакт', openMap: 'Відкрити мапу', sendMessageTo: 'Написати', sendLocation: 'Надіслати геопозицію', locating: 'Визначаю місцезнаходження…', noLocation: 'Браузер не дав доступу до геопозиції', shareContact: 'Надіслати контакт', newPoll: 'Нове опитування', pollQuestion: 'Питання', pollOption: 'Варіант відповіді', addOption: 'Додати варіант', anonymous: 'Анонімне голосування', multipleAnswers: 'Кілька варіантів відповіді', quizMode: 'Режим вікторини', rightAnswer: 'Позначте правильну відповідь', pollNeeds: 'Потрібне питання й щонайменше два варіанти', dice: 'Кубик', diceValue: (v) => `Випало: ${v}`,
    pinMsg: 'Закріпити', unpinMsg: 'Відкріпити', pinForBoth: 'Також закріпити для', notifyAll: 'Сповістити всіх учасників',
    pin: 'Закріпити', unpin: 'Відкріпити', markRead: 'Позначити прочитаним', markUnread: 'Позначити непрочитаним', toArchive: 'До архіву', fromArchive: 'Повернути з архіву',
    deleteChat: 'Видалити чат', leave: 'Вийти', alsoFor: 'Також видалити для', select: 'Вибрати', selected: 'вибрано', gifs: 'GIF', recording: 'Запис…', micDenied: 'Немає доступу до мікрофона',
    connecting: "З'єднання…", draft: 'Чернетка', pinnedMsg: 'Закріплене повідомлення', play: 'Відтворити',
    commonChats: 'спільних чатів', back: 'Назад', close: 'Закрити', jump: 'До останніх', unread: 'Непрочитані', spoiler: 'спойлер', pinned: 'Закріплено',
  },
  en: {
    chats: 'Chats', all: 'All chats', archive: 'Archive', saved: 'Saved Messages', settings: 'Settings', night: 'Night mode', logout: 'Log out',
    search: 'Search', searchChats: 'Chats and people', searchMessages: 'Messages', nothing: 'Nothing found', message: 'Message',
    online: 'online', recently: 'last seen recently', lastWeek: 'last seen within a week', lastMonth: 'last seen within a month', lastSeen: 'last seen',
    members: 'members', subscribers: 'subscribers', typing: 'typing…', you: 'You', today: 'Today', yesterday: 'Yesterday',
    reply: 'Reply', edit: 'Edit', copy: 'Copy text', forward: 'Forward', del: 'Delete', delAll: 'Delete for everyone', delMe: 'Delete for me',
    editing: 'Editing', replyTo: 'Reply to', forwardTo: 'Forward to…', forwarded: 'Forwarded from', edited: 'edited', cancel: 'Cancel', save: 'Save',
    mute: 'Mute', unmute: 'Unmute', muted: 'muted', info: 'Info', bio: 'Bio', username: 'Username', phone: 'Phone',
    profile: 'My profile', editProfile: 'Edit profile', first: 'First name', last: 'Last name', general: 'General', notifications: 'Notifications',
    privacy: 'Privacy and security', sessions: 'Active sessions', terminate: 'Terminate', thisDevice: 'This device', folders: 'Chat folders',
    language: 'Language', theme: 'Theme', themeBlood: 'Blood', themeLight: 'Light', themeDark: 'Dark', themeSystem: 'System', accent: 'Accent color',
    textSize: 'Text size', enterSends: 'Send with Enter', desktopNotes: 'Desktop notifications', sound: 'Sound', previews: 'Show message text',
    about: 'About', core: 'MTProto core in Blood (WebAssembly)', data: 'Data', clearCache: 'Clear file cache', download: 'Download',
    attach: 'Attach', sendPhoto: 'Send as photo', sendFile: 'Send as file', caption: 'Caption', uploading: 'Uploading', loading: 'Loading…',
    pickChat: 'Select a chat to start messaging', readOnly: 'Read only', photo: 'Photo', video: 'Video', voice: 'Voice message',
    round: 'Video message', gif: 'GIF', sticker: 'Sticker', file: 'File', audio: 'Audio', service: 'Service message', emoji: 'Emoji',
    newMessage: 'New message', newGroup: 'New group', newChannel: 'New channel', contacts: 'Contacts', groupName: 'Group name', channelName: 'Channel name',
    description: 'Description', create: 'Create', next: 'Next', vote: 'Vote', votes: 'votes', poll: 'Poll', quiz: 'Quiz', retract: 'Retract vote',
    stickers: 'Stickers', changePhoto: 'Change photo', membersList: 'Members', online2: 'online',
    pvKey0: 'Phone number', pvKey1: 'Last seen & online', pvKey2: 'Profile photo', pvKey3: 'Forwarded messages', pvKey4: 'Calls', pvKey5: 'Group invites',
    whoCan: 'Who can see', everybody: 'Everybody', myContacts: 'My contacts', nobody: 'Nobody', alwaysShare: 'Always share with', neverShare: 'Never share with', addUsers: 'Add users',
    blockedUsers: 'Blocked users', blockUser: 'Block a user', unblock: 'Unblock', twoStep: 'Two-step verification', on: 'On', off: 'Off', none: 'None',
    username: 'Username', usernameHint: '5+ characters: a–z, 0–9 and _', usernameFree: (v) => `@${v} is available`, usernameTaken: 'This username is taken', usernameBad: 'Invalid username',
    editChat: 'Edit', inviteLink: 'Invite link', addMembers: 'Add members', removeMember: 'Remove from group', linkCopied: 'Link copied',
    mute1h: 'Mute for 1 hour', mute8h: 'Mute for 8 hours', mute2d: 'Mute for 2 days', muteForever: 'Mute forever',
    scheduled: 'Scheduled messages', sendLater: 'Send later', schedule: 'Schedule', scheduledFor: 'Will be sent', sendNow: 'Send now', pickLater: 'Pick a time in the future',
    addContact: 'Add contact', deleteContact: 'Delete contact', contactAdded: 'Contact added', notOnTelegram: 'This number is not on Telegram', add: 'Add',
    hideSender: 'Hide sender name', link: 'Copy link',
    owner: 'owner', adminRole: 'admin', makeAdmin: 'Make admin', dismissAdmin: 'Dismiss admin',
    readBy: 'Seen by',
    chatBg: 'Chat background', default: 'Default', ownColor: 'Custom color', recent: 'Recent', allEmoji: 'All',
    newFolder: 'New folder', folderName: 'Folder name', included: 'Included chats', excluded: 'Excluded chats', addChats: 'Add chats', deleteFolder: 'Delete folder', folderEmpty: 'Add chats or chat types', chatsN: 'chats',
    ft_contacts: 'Contacts', ft_non_contacts: 'Non-contacts', ft_groups: 'Groups', ft_broadcasts: 'Channels', ft_bots: 'Bots', ft_exclude_muted: 'Muted', ft_exclude_read: 'Read', ft_exclude_archived: 'Archived',
    sh_media: 'Media', sh_files: 'Files', sh_links: 'Links', sh_voice: 'Voice',
    allReactions: 'All reactions',
    openLink: 'Open this link?', open: 'Open', badLink: 'This link can\'t be opened', copied: 'Copied', unsupportedButton: 'This button is not supported yet',
    noMessagesThen: 'No messages from that date',
    scopeUsers: 'Private chats', scopeGroups: 'Groups', scopeChannels: 'Channels', exceptions: (n) => `${n} exception${n === 1 ? '' : 's'}`,
    autoDelete: 'Auto-delete messages', autoDeleteHint: 'New messages in this chat will be deleted after the chosen time.', slowMode: 'Slow mode', slowModeHint: 'Members can send one message per chosen interval.', endOthers: 'Terminate all other sessions', endOthersAsk: 'Terminate all sessions except this one?', othersEnded: 'Other sessions terminated',
    apiHint: 'my.telegram.org → API development tools. Kept in this browser only.', continue: 'Continue', importLabel: 'Already signed in with js/tg.mjs? Import session.json', importHint: '~/.config/blood-telegram/session.json is read in this tab and kept in this browser only; no code needed.', importing: (dc) => `importing session for DC${dc}`, importFailed: 'import failed', askPhone: 'Phone number (international format)', askCode: 'Code from Telegram', askPassword: '2FA password', sentVia: (how) => `sent via ${how}`, signedInAs: 'signed in as', error: 'error',
    act_typing: 'typing…', act_voice: 'recording a voice message…', act_round: 'recording a video message…', act_video: 'sending a video…', act_photo: 'sending a photo…', act_file: 'sending a file…', act_sticker: 'choosing a sticker…', act_location: 'choosing a location…', act_contact: 'choosing a contact…', act_game: 'playing a game…',
    stickersPage: 'Stickers', mySets: 'My sets', findSets: 'Find sets', stickersN: 'stickers', view: 'View', addStickers: (n) => `Add ${n} stickers`, removeStickers: 'Remove set', stickersAdded: 'Set added', stickersRemoved: 'Set removed',
    commentsN: (n) => `${n} comment${n === 1 ? '' : 's'}`, leaveComment: 'Leave a comment', commentsTitle: 'Comments', noComments: 'No comments yet',
    topic: 'Topic', newTopic: 'New topic', topicName: 'Topic name', topicsN: (n) => `${n} topic${n === 1 ? '' : 's'}`,
    dataStorage: 'Data and storage', devices: 'Devices', data: 'Data and storage', autoDownload: 'Automatic media download', photos: 'Photos', videosGifs: 'Videos and GIFs', autoplay: 'Autoplay',
    unreadMessages: 'Unread messages',
    joinChannel: 'Join channel', joinGroup: 'Join group', joinedChannel: 'You joined the channel', joinedGroup: 'You joined the group', noSuchUser: 'There is no such username',
    addLink: 'Add a link',
    asSpoiler: 'Hide with a spoiler',
    searchFrom: 'Messages from',
    replyPrivately: 'Reply privately',
    saveGif: 'Save GIF', gifSaved: 'GIF saved', removeGif: 'Remove from GIFs',
    membersP: ['member', 'members'], subscribersP: ['subscriber', 'subscribers'], bot: 'bot',
    seenJustNow: 'last seen just now', seenMinAgo: (n) => `last seen ${n} minute${n === 1 ? '' : 's'} ago`, seenTodayAt: (c) => `last seen today at ${c}`, seenYesterdayAt: (c) => `last seen yesterday at ${c}`,
    votesP: ['vote', 'votes'], commonP: ['chat in common', 'chats in common'], stickersP: ['sticker', 'stickers'],
    floodSec: (n) => `Too many requests, wait ${n} s`, floodMin: (n) => `Too many requests, wait ${n} min`, errWriteForbidden: 'You can\'t write in this chat', errBanned: 'You are banned from writing here', errAdminRequired: 'Admin rights are needed', errPeerFlood: 'Telegram has limited sending messages for now', errTooLong: 'The message is too long', errTooManyChannels: 'You are in too many channels', errSlowmode: 'Slow mode is on, please wait',
    topicRename: 'Rename', topicPin: 'Pin', topicUnpin: 'Unpin', topicClose: 'Close topic', topicReopen: 'Reopen topic', topicDelete: 'Delete topic', topicDeleteAsk: (x) => `Delete the topic “${x}” with all its messages?`, topicClosedNote: 'The topic is closed', save: 'Save',
    archiveSettings: 'Archive settings', unmutedChats: 'Unmuted chats', keepUnmuted: 'Always keep archived', keepUnmutedNote: 'Archived chats stay in the archive when a new message comes', folderChats: 'Chats from folders', keepFolders: 'Always keep archived', keepFoldersNote: 'Archived chats from folders stay in the archive when a new message comes', newChatsUnknown: 'New chats from unknown users', archiveMuteNew: 'Archive and mute', archiveMuteNewNote: 'New chats from people not in your contacts go to the archive with notifications off', hideReadTime: 'Hide read time', hideReadTimeNote: 'Others won\'t see when you read their messages, and you won\'t see theirs', done: 'Done',
    birthday: 'Birthday', bdayDay: 'Day', bdayMonth: 'Month', bdayYear: 'Year (optional)', bdayRemove: 'Remove birthday',
    suggestByEmoji: 'Suggest stickers by emoji', suggestByEmojiNote: 'When the field holds one emoji, matching stickers show above it', loopStickers: 'Loop animated stickers',
    adminRights: 'Admin rights', whatCanAdmin: 'What can this admin do?', adminTitle: 'Custom title', pickOneRight: 'Keep at least one right', right_changeInfo: 'Change info', right_post: 'Post messages', right_editPosts: 'Edit messages of others', right_deleteMsgs: 'Delete messages', right_banUsers: 'Ban users', right_inviteUsers: 'Invite users via link', right_pinMsgs: 'Pin messages', right_manageTopics: 'Manage topics', right_manageCalls: 'Manage live streams', right_anonymous: 'Remain anonymous', right_addAdmins: 'Add new admins',
    permissions: 'Permissions', whatCanMembers: 'What can members of this group do?', writingOff: 'Sending messages is restricted', perm_text: 'Send messages', perm_media: 'Send media', perm_stickers: 'Stickers and GIFs', perm_links: 'Link previews', perm_polls: 'Polls', perm_addMembers: 'Add members', perm_pin: 'Pin messages', perm_changeInfo: 'Change group info', perm_topics: 'Create topics',
    restrictSaving: 'Restrict saving content', restrictSavingNote: 'Members won\'t be able to forward, copy or save messages', signMessages: 'Sign messages', signMessagesNote: 'Posts will carry the author\'s name', historyNew: 'Chat history for new members', historyNewNote: 'New members will see messages sent before they joined',
    copyBtn: 'Copy', deleteBtn: 'Delete', joinedP: ['joined', 'joined'], inviteLinks: 'Invite links', mainLink: 'Primary link', extraLinks: 'Additional links', revokedLinks: 'Revoked links', newLink: 'Create a new link', revoke: 'Revoke', linkName: 'Link name (only admins see it)', requestApproval: 'Request admin approval', requestApprovalNote: 'New members join only after an admin approves them', expiresIn: 'Expires', usageLimit: 'Number of uses', noLimit: 'no limit', never: 'Never', hour1: '1 hour', day1: '1 day', week1: '1 week', leftN: (n) => `${n} left`, withApproval: 'with approval', expired: 'expired', expiresOn: 'until', joinRequests: 'Join requests', noRequests: 'No requests yet', addToGroup: 'Add to group', addToChannel: 'Add to channel', dismiss: 'Dismiss',
    reactionsTitle: 'Reactions', reactAll: 'All reactions', reactSome: 'Some reactions', reactNone: 'No reactions', reactSomeN: 'reactions allowed', reactPick: 'Allowed reactions', pickOneReaction: 'Pick at least one reaction',
    recentActions: 'Recent actions', noActions: 'Nothing here yet', nothingFound: 'Nothing found',
    sendSilent: 'Send without sound', linkPreview: 'Link preview',
    stopPoll: 'Stop poll', stopQuiz: 'Stop quiz', stopPollNote: 'Nobody will be able to vote any more, and the results will be final.', stopPollBtn: 'Stop', pollClosed: 'Final results', showVotes: 'View votes',
    restrictMember: 'Restrict', restrictedRole: 'restricted', whatCanMember: 'What can this member do?', banMember: 'Ban', removedUsers: 'Removed users', removedNote: 'Removed from the chat', unban: 'Unban', noRemoved: 'Nobody was removed',
    addToContacts: 'Add to contacts', editContact: 'Edit contact', unblockUser: 'Unblock', shareMyPhone: 'Share my phone number', shareMyPhoneNote: (n) => `${n} will see your phone number`,
    clearHistory: 'Clear history', clearHistoryNote: 'All messages in this chat will be deleted; the chat stays in the list.', clearForAll: 'Clear for all members',
    addToFolder: 'Add to folder',
    discussion: 'Discussion', discussionNote: 'Pick a group where subscribers will discuss the channel\'s posts.', unlinkGroup: 'Unlink the group', noGroups: 'No groups to pick', linkedChannel: 'Linked channel',
    markAllRead: 'Mark all as read', editFolder: 'Edit folder',
    channelType: 'Public channel link', groupType: 'Public group link', publicLinkNote: 'Anyone can find the chat by it and join. Leave it empty to keep the chat private.', privateChat: 'private', privateNote: 'The chat will be private: people join only with an invite link', checking: 'Checking…', usernameInvalid: 'The link: 5–32 characters, Latin letters, digits and _, starting with a letter',
    deleteChannel: 'Delete channel', deleteGroup: 'Delete group', deleteChannelNote: 'The channel and all its posts will be deleted for every subscriber. This can\'t be undone.', deleteGroupNote: 'The group and all its messages will be deleted for every member. This can\'t be undone.', deleteSure: 'I understand this can\'t be undone',
    topicsOn: 'Topics', topicsOnNote: 'The chat is split into topics, each with its own messages', topicsUpgradeNote: 'The chat is split into topics; the group becomes a supergroup',
    passcodeLock: 'Passcode lock', passcodeNote: 'The passcode hides the app on this device until it is typed. It does not encrypt the data in the browser.', passcodeOn: 'Turn passcode on', passcodeOff: 'Turn passcode off', passcodeChange: 'Change passcode', passcodeNew: 'New passcode', passcodeEnter: 'Passcode (4 or more)', passcodeRepeat: 'Again', passcodeShort: 'The passcode needs at least 4 characters', passcodeMismatch: 'The passcodes don\'t match', passcodeWrong: 'Wrong passcode', passcodeTitle: 'Enter your passcode', unlock: 'Unlock', lockNow: 'Lock', autoLock: 'Auto-lock', autoLockOff: 'Off', min1: 'in 1 min', min5: 'in 5 min', hours5: 'in 5 h',
    twoStepNote: 'A cloud password is asked, besides the code, when you sign in on a new device.', twoStepOnNote: 'Your cloud password is on. It is asked when you sign in on a new device.', pwOn: 'Set a cloud password', pwChange: 'Change password', pwOff: 'Turn password off', pwOffBtn: 'Turn off', pwCurrent: 'Current password', pwNew: 'New password', pwHint: 'Hint', pwHintPh: 'Hint (optional)', pwHintSame: 'The hint must not be the password', pwEmpty: 'Type a password', pwWrong: 'Wrong password', pwWorking: 'Checking…', pwSet: 'Cloud password set', pwChanged: 'Password changed', pwRemoved: 'Cloud password turned off', loadFailed: 'Could not load',
    pinnedP: ['pinned message', 'pinned messages'], unpinAll: 'Unpin all messages', unpinAllAsk: 'Unpin all pinned messages in this chat?', reportSpam: 'Report spam', reportSpamUser: 'Report spam from this user?', reportSpamChat: 'Report spam in this chat?', blockAsk: 'Block this user? They won\'t be able to message or call you.', report: 'Report', block: 'Block', reported: 'Report sent',
    favStickers: 'Favorites', favAdd: 'Add to Favorites', favRemove: 'Remove from Favorites', favAdded: 'Sticker added to Favorites', favRemoved: 'Sticker removed from Favorites', removeRecent: 'Remove from Recent',
    pvKey6: 'Bio', pvKey8: 'Date of birth', findByPhone: 'Who can find me by my number', findByPhoneNote: 'Users who have your number saved in their contacts will also see it if they are allowed to see your number.',
    savedChats: 'Saved Messages by chat', myNotes: 'My Notes',
    powerSaving: 'Power saving', powerLowBattery: 'When the battery is low', powerLowBatteryNote: 'Below 15% and not charging, animations and effects are switched off.', animations: 'Animations', animInterface: 'Interface animations', animStickers: 'Animated stickers', animGifs: 'Autoplay GIFs', animEffects: 'Background effects',
    recommendedFolders: 'Recommended folders',
    searchMembers: 'Search members', mf_all: 'All', mf_admins: 'Admins', mf_bots: 'Bots',
    reactionsTitle: 'Reactions', reactionsP: ['reaction', 'reactions'],
    sort_seen: 'By last seen', sort_name: 'By name',
    sendAsTitle: 'Send message as', personalAccount: 'Personal account',
    addAccount: 'Add account', account: 'Account', accountsMax: 'You can add up to three accounts', backToAccounts: '← Back',
    replaceMedia: 'Replace', via: 'via', botWhat: 'What can this bot do?', botStart: 'Start',
    tabChats: 'Chats', tabMedia: 'Media', tabLinks: 'Links', tabFiles: 'Files', tabMusic: 'Music', tabVoice: 'Voice',
    send: 'Send', photoOrVideo: 'Photo or video', fileItem: 'File', location: 'Location', liveLocation: 'Live location', contactItem: 'Contact', openMap: 'Open map', sendMessageTo: 'Message', sendLocation: 'Send location', locating: 'Finding your location…', noLocation: 'The browser did not share the location', shareContact: 'Share contact', newPoll: 'New poll', pollQuestion: 'Question', pollOption: 'Option', addOption: 'Add an option', anonymous: 'Anonymous voting', multipleAnswers: 'Multiple answers', quizMode: 'Quiz mode', rightAnswer: 'Mark the right answer', pollNeeds: 'A question and at least two options are needed', dice: 'Dice', diceValue: (v) => `Rolled: ${v}`,
    pinMsg: 'Pin', unpinMsg: 'Unpin', pinForBoth: 'Also pin for', notifyAll: 'Notify all members',
    pin: 'Pin', unpin: 'Unpin', markRead: 'Mark as read', markUnread: 'Mark as unread', toArchive: 'Archive', fromArchive: 'Unarchive',
    deleteChat: 'Delete chat', leave: 'Leave', alsoFor: 'Also delete for', select: 'Select', selected: 'selected', gifs: 'GIFs', recording: 'Recording…', micDenied: 'No access to the microphone',
    connecting: 'Connecting…', draft: 'Draft', pinnedMsg: 'Pinned message', play: 'Play',
    commonChats: 'chats in common', back: 'Back', close: 'Close', jump: 'Jump to latest', unread: 'Unread', spoiler: 'spoiler', pinned: 'Pinned',
  },
};
let lang = 'ru';
export const setLang = (l) => { lang = STR[l] ? l : 'ru'; };
export const getLang = () => lang;
export const t = (k, ...a) => { const v = STR[lang][k] ?? STR.en[k] ?? k; return typeof v === 'function' ? v(...a) : v; };

// ---------- dates and sizes ----------
const pad = (n) => String(n).padStart(2, '0');
export const clock = (unix) => { const d = new Date(unix * 1000); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const sameDay = (a, b) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
export function listTime(unix, now = new Date()) {
  const d = new Date(unix * 1000);
  if (sameDay(d, now)) return clock(unix);
  if (now - d < 6 * 86400e3 && d < now) return d.toLocaleDateString(lang, { weekday: 'short' });
  return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${String(d.getFullYear()).slice(2)}`;
}
export function dayLabel(unix, now = new Date()) {
  const d = new Date(unix * 1000), y = new Date(now); y.setDate(now.getDate() - 1);
  if (sameDay(d, now)) return t('today');
  if (sameDay(d, y)) return t('yesterday');
  return d.toLocaleDateString(lang, { day: 'numeric', month: 'long', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}
export const dayKey = (unix) => { const d = new Date(unix * 1000); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
export const size = (n) => n >= 1 << 30 ? (n / (1 << 30)).toFixed(1) + ' GB' : n >= 1 << 20 ? (n / (1 << 20)).toFixed(1) + ' MB' : n >= 1024 ? Math.round(n / 1024) + ' KB' : n + ' B';
export const duration = (s) => `${Math.floor(s / 60)}:${pad(s % 60)}`;

/// Russian and Ukrainian plural forms: one, few (2–4), many; English: one, other.
/// "12 марта" or "12 марта 1990" in the page's language.
export function birthdayText(day, month, year = 0) {
  if (!day) return '';
  const tag = { ru: 'ru-RU', uk: 'uk-UA', en: 'en-GB' }[getLang()] || 'en-GB';
  const dm = new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'long', timeZone: 'UTC' }).format(Date.UTC(2000, month - 1, day));
  return year ? `${dm} ${year}` : dm;
}
export function plural(n, key) {
  const forms = t(key); if (!Array.isArray(forms)) return forms;
  if (forms.length === 2) return forms[n === 1 ? 0 : 1];
  const a = n % 10, b = n % 100;
  return forms[a === 1 && b !== 11 ? 0 : a >= 2 && a <= 4 && (b < 10 || b >= 20) ? 1 : 2];
}
export function statusText(p, now = Date.now() / 1000) {
  if (!p) return '';
  if (p.kind === 'channel') return p.members ? `${p.members.toLocaleString(lang)} ${plural(p.members, p.broadcast ? 'subscribersP' : 'membersP')}` : '';
  if (p.kind === 'chat') return p.members ? `${p.members} ${plural(p.members, 'membersP')}` : '';
  if (p.bot) return t('bot');
  const s = p.status || '';
  if (s === 'online') return t('online');
  if (s === 'recently') return t('recently');
  if (s === 'last week') return t('lastWeek');
  if (s === 'last month') return t('lastMonth');
  if (s.startsWith('offline:')) {
    // As Telegram says it: just now, N minutes ago, today/yesterday at 14:30, or the date.
    const ts = Number(s.slice(8)), ago = now - ts, day = dayKey(ts);
    if (ago < 60) return t('seenJustNow');
    if (ago < 3600) return t('seenMinAgo', Math.floor(ago / 60));
    if (day === dayKey(now)) return t('seenTodayAt', clock(ts));
    if (day === dayKey(now - 86400)) return t('seenYesterdayAt', clock(ts));
    return `${t('lastSeen')} ${new Date(ts * 1000).toLocaleDateString(lang, { day: '2-digit', month: '2-digit', year: '2-digit' })}`;
  }
  return '';
}

// ---------- avatars ----------
const COLORS = ['#e17076', '#7bc862', '#e5ca77', '#65aadd', '#a695e7', '#ee7aae', '#6ec9cb', '#faa774'];
export const avatarColor = (id) => COLORS[Number(BigInt(id || 0) % 7n)];
export function initials(name) {
  const w = String(name || '?').trim().split(/\s+/).filter(Boolean);
  const pick = (s) => [...s][0] || '';
  return ((w[0] ? pick(w[0]) : '?') + (w[1] ? pick(w[1]) : '')).toUpperCase();
}

// ---------- entities -> HTML ----------
const SAFE_URL = /^(https?:\/\/|tg:\/\/|mailto:)/i;
export function linkHref(url) {
  if (SAFE_URL.test(url)) return url;
  if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(url)) return 'https://' + url;
  return null;
}
const ORDER = ['pre', 'blockquote', 'text_url', 'url', 'email', 'mention', 'mention_name', 'hashtag', 'bold', 'italic', 'underline', 'strike', 'spoiler', 'code'];
function wrap(type, inner, e, raw) {
  switch (type) {
    case 'bold': return `<b>${inner}</b>`;
    case 'italic': return `<i>${inner}</i>`;
    case 'underline': return `<u>${inner}</u>`;
    case 'strike': return `<s>${inner}</s>`;
    case 'code': return `<code>${inner}</code>`;
    case 'pre': return `<pre>${inner}</pre>`;
    case 'blockquote': return `<blockquote>${inner}</blockquote>`;
    case 'spoiler': return `<span class="spoiler" title="${t('spoiler')}">${inner}</span>`;
    case 'text_url': case 'url': { const h = linkHref(type === 'url' ? raw : e.url); return h ? `<a href="${esc(h)}" target="_blank" rel="noopener noreferrer">${inner}</a>` : inner; }
    case 'email': return `<a href="mailto:${esc(raw)}">${inner}</a>`;
    case 'mention': return `<span class="mention" data-user="${esc(raw.replace(/^@/, ''))}">${inner}</span>`;
    case 'mention_name': return `<span class="mention" data-peer="${esc(e.url || '')}">${inner}</span>`;
    case 'hashtag': return `<span class="mention" data-tag="${esc(raw)}">${inner}</span>`;
  }
  return inner;
}
/// Message text with its entities as safe HTML. Offsets are UTF-16 units, like JS strings.
export function richText(text, entities = []) {
  const ents = entities.filter((e) => ORDER.includes(e.type) && e.length > 0 && e.offset >= 0 && e.offset < text.length);
  const cuts = new Set([0, text.length]);
  for (const e of ents) { cuts.add(e.offset); cuts.add(Math.min(text.length, e.offset + e.length)); }
  const pts = [...cuts].sort((a, b) => a - b);
  let html = '';
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], raw = text.slice(a, b);
    let inner = esc(raw).replace(/\n/g, '<br>');
    const on = ents.filter((e) => e.offset <= a && e.offset + e.length >= b).sort((x, y) => ORDER.indexOf(y.type) - ORDER.indexOf(x.type));
    for (const e of on) inner = wrap(e.type, inner, e, text.slice(e.offset, e.offset + e.length));
    html += inner;
  }
  return html;
}

// ---------- composer markdown -> entities ----------
// **bold**  __italic__  ~~strike~~  ||spoiler||  `code`  ```pre```  [text](https://link)
const MD = [
  [/```(?:([\w+-]+)\n)?([\s\S]+?)```/y, (m) => ({ type: 'pre', text: m[2], url: m[1] || '' })],
  [/`([^`\n]+)`/y, (m) => ({ type: 'code', text: m[1] })],
  [/\*\*([\s\S]+?)\*\*/y, (m) => ({ type: 'bold', text: m[1] })],
  [/__([\s\S]+?)__/y, (m) => ({ type: 'italic', text: m[1] })],
  [/~~([\s\S]+?)~~/y, (m) => ({ type: 'strike', text: m[1] })],
  [/\|\|([\s\S]+?)\|\|/y, (m) => ({ type: 'spoiler', text: m[1] })],
  [/\[([^\]\n]+)\]\(((?:https?:\/\/|tg:\/\/)[^)\s]+)\)/y, (m) => ({ type: 'text_url', text: m[1], url: m[2] })],
];
export function parseMarkdown(src) {
  let out = '', i = 0; const entities = [];
  while (i < src.length) {
    let hit = null;
    for (const [re, mk] of MD) { re.lastIndex = i; const m = re.exec(src); if (m) { hit = [m, mk(m)]; break; } }
    if (!hit) { out += src[i]; i++; continue; }
    const [m, e] = hit;
    if (e.type !== 'pre' && e.type !== 'code' && e.type !== 'text_url') {
      // Formatting can nest: parse the inside and shift its entities.
      const inner = parseMarkdown(e.text);
      entities.push({ type: e.type, offset: out.length, length: inner.text.length });
      for (const x of inner.entities) entities.push({ ...x, offset: x.offset + out.length });
      out += inner.text;
    } else {
      entities.push({ type: e.type, offset: out.length, length: e.text.length, ...(e.url ? { url: e.url } : {}) });
      out += e.text;
    }
    i += m[0].length;
  }
  return { text: out, entities };
}

// ---------- previews ----------
export function mediaLabel(m) {
  if (!m) return '';
  if (m.type === 'photo') return t('photo');
  if (m.type === 'other') return m.label;
  if (m.type === 'geo') return m.duration ? t('liveLocation') : t('location');
  if (m.type === 'venue') return `📍 ${m.title}`;
  if (m.type === 'contact') return `${t('contactItem')}: ${m.name}`;
  if (m.type === 'dice') return m.emoji;
  if (m.type === 'poll') return `📊 ${m.label}`;
  if (m.type === 'webpage') return '';
  if (m.type === 'doc') {
    if (m.kind === 'sticker') return `${m.emoji || ''} ${t('sticker')}`.trim();
    if (m.kind === 'file') return m.name || t('file');
    if (m.kind === 'audio') return m.label || m.name || t('audio');
    return t(m.kind);
  }
  return '';
}
/// Auto-delete periods as the settings show them: 1 day, 1 week, 1 month, or a number of seconds/hours.
export function ttlLabel(sec) {
  const ru = lang === 'ru', uk = lang === 'uk';
  if (uk) {
    if (!sec) return 'Вимк.';
    const n = { 86400: '1 день', 604800: '1 тиждень', 2678400: '1 місяць', 31536000: '1 рік' }[sec]; if (n) return n;
    if (sec % 3600 === 0) return `${sec / 3600} год`; if (sec % 60 === 0) return `${sec / 60} хв`; return `${sec} с`;
  }
  if (!sec) return ru ? 'Выкл' : 'Off';
  const named = { 86400: ru ? '1 день' : '1 day', 604800: ru ? '1 неделя' : '1 week', 2678400: ru ? '1 месяц' : '1 month', 31536000: ru ? '1 год' : '1 year' };
  if (named[sec]) return named[sec];
  if (sec % 3600 === 0) return ru ? `${sec / 3600} ч` : `${sec / 3600} h`;
  if (sec % 60 === 0) return ru ? `${sec / 60} мин` : `${sec / 60} min`;
  return ru ? `${sec} сек` : `${sec} s`;
}

// The core writes service messages in English; these are the Russian forms (neutral where Russian
// would show a gender we don't know).
const SERVICE_RU = [
  [/^created the group "(.*)"$/s, (x) => `создал(а) группу «${x}»`],
  [/^created the channel "(.*)"$/s, (x) => `Канал «${x}» создан`],
  [/^changed the name to "(.*)"$/s, (x) => `изменил(а) название на «${x}»`],
  [/^created the topic "(.*)"$/s, (x) => `создал(а) тему «${x}»`],
  [/^renamed the topic to "(.*)"$/s, (x) => `переименовал(а) тему в «${x}»`],
  [/^closed the topic$/, () => 'закрыл(а) тему'],
  [/^reopened the topic$/, () => 'открыл(а) тему заново'],
  [/^edited the topic$/, () => 'изменил(а) тему'],
  [/^set messages to auto-delete after (\d+)s$/, (x) => `установил(а) автоудаление сообщений: ${ttlLabel(Number(x))}`],
  [/^changed the photo$/, () => 'изменил(а) фото'],
  [/^removed the photo$/, () => 'удалил(а) фото'],
  [/^joined$/, () => 'вступил(а) в группу'],
  [/^left$/, () => 'покинул(а) группу'],
  [/^joined by invite link$/, () => 'вступил(а) по ссылке-приглашению'],
  [/^joined after a request$/, () => 'вступил(а) после одобрения заявки'],
  [/^pinned a message$/, () => 'закрепил(а) сообщение'],
  [/^history cleared$/, () => 'История очищена'],
  [/^video call$/, () => 'Видеозвонок'],
  [/^call$/, () => 'Звонок'],
  [/^group call$/, () => 'Групповой звонок'],
  [/^joined Telegram$/, () => 'теперь в Telegram'],
  [/^took a screenshot$/, () => 'сделал(а) снимок экрана'],
  [/^disabled the auto-delete timer$/, () => 'отключил(а) автоудаление сообщений'],
  [/^group upgraded to a supergroup$/, () => 'Группа преобразована в супергруппу'],
  [/^service message$/, () => 'Сервисное сообщение'],
];
const SERVICE_UK = [
  [/^created the group "(.*)"$/s, (x) => `створив(ла) групу «${x}»`],
  [/^created the channel "(.*)"$/s, (x) => `Канал «${x}» створено`],
  [/^changed the name to "(.*)"$/s, (x) => `змінив(ла) назву на «${x}»`],
  [/^created the topic "(.*)"$/s, (x) => `створив(ла) тему «${x}»`],
  [/^renamed the topic to "(.*)"$/s, (x) => `перейменував(ла) тему на «${x}»`],
  [/^closed the topic$/, () => 'закрив(ла) тему'],
  [/^reopened the topic$/, () => 'відкрив(ла) тему знову'],
  [/^edited the topic$/, () => 'змінив(ла) тему'],
  [/^set messages to auto-delete after (\d+)s$/, (x) => `увімкнув(ла) автовидалення повідомлень: ${ttlLabel(Number(x))}`],
  [/^changed the photo$/, () => 'змінив(ла) фото'],
  [/^removed the photo$/, () => 'видалив(ла) фото'],
  [/^joined$/, () => 'вступив(ла) до групи'],
  [/^left$/, () => 'вийшов(ла) з групи'],
  [/^joined by invite link$/, () => 'вступив(ла) за посиланням-запрошенням'],
  [/^joined after a request$/, () => 'вступив(ла) після схвалення заявки'],
  [/^pinned a message$/, () => 'закріпив(ла) повідомлення'],
  [/^history cleared$/, () => 'Історію очищено'],
  [/^video call$/, () => 'Відеодзвінок'],
  [/^call$/, () => 'Дзвінок'],
  [/^group call$/, () => 'Груповий дзвінок'],
  [/^joined Telegram$/, () => 'тепер у Telegram'],
  [/^took a screenshot$/, () => 'зробив(ла) знімок екрана'],
  [/^disabled the auto-delete timer$/, () => 'вимкнув(ла) автовидалення повідомлень'],
  [/^group upgraded to a supergroup$/, () => 'Групу перетворено на супергрупу'],
  [/^service message$/, () => 'Службове повідомлення'],
];
export function serviceText(text) {
  if (lang === 'ru') for (const [re, f] of SERVICE_RU) { const m = re.exec(text); if (m) return f(m[1]); }
  if (lang === 'uk') for (const [re, f] of SERVICE_UK) { const m = re.exec(text); if (m) return f(m[1]); }
  const ttl = /^set messages to auto-delete after (\d+)s$/.exec(text);
  return ttl ? `set messages to auto-delete after ${ttlLabel(Number(ttl[1]))}` : text;
}
/// Voice waveforms as Telegram packs them: 5-bit samples (0..31), little-endian bit order.
export function unpackWave(hex) {
  if (!hex) return [];
  const b = new Uint8Array(hex.match(/../g).map((x) => parseInt(x, 16))), n = Math.floor(b.length * 8 / 5), out = [];
  for (let i = 0; i < n; i++) { const bit = i * 5, j = bit >> 3, v = (b[j] | ((b[j + 1] || 0) << 8)) >> (bit & 7); out.push(v & 31); }
  return out;
}
export function packWave(samples) {
  const b = new Uint8Array(Math.ceil(samples.length * 5 / 8));
  samples.forEach((v, i) => { const bit = i * 5, j = bit >> 3, x = (Math.max(0, Math.min(31, v | 0)) << (bit & 7)); b[j] |= x & 255; if (j + 1 < b.length) b[j + 1] |= x >> 8; });
  return b;
}
/// Resamples a waveform to `n` bars (peaks), for drawing.
export function waveBars(samples, n) {
  if (!samples.length) return new Array(n).fill(2);
  return Array.from({ length: n }, (_, i) => { const a = Math.floor(i * samples.length / n), z = Math.max(a + 1, Math.floor((i + 1) * samples.length / n)); return Math.max(...samples.slice(a, z)); });
}
export const previewText = (m) => m ? (m.service ? serviceText(m.service) : [mediaLabel(m.media), m.text].filter(Boolean).join(m.text && m.media ? ', ' : '')) : '';
export const QUICK_REACTIONS = ['👍', '❤', '🔥', '😂', '😮', '😢', '🙏', '👎'];
export const EMOJI = '😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😗 😋 😛 😜 🤪 😝 🤑 🤗 🤭 🤫 🤔 🤐 🤨 😐 😑 😶 😏 😒 🙄 😬 😮 😯 😲 😳 🥺 😢 😭 😤 😠 😡 🤯 😱 😨 😰 😥 😓 🤤 😴 🥱 😷 🤒 🤕 🤢 🤮 🥵 🥶 🥴 😵 🤠 🥳 😎 🤓 🧐 👍 👎 👌 ✌ 🤞 🤟 🤘 👋 👏 🙌 🙏 💪 ❤ 🧡 💛 💚 💙 💜 🖤 💔 💯 🔥 ⭐ ✨ 🎉 🎁 ✅ ❌ ⚡ 💡 📌 🚀'.split(' ');

/// One line of the admin log, in the page's language. names(key) gives a person's name.
const LOG = {
  ru: { title: (e) => `изменил(а) название на «${e.b}»`, about: () => 'изменил(а) описание', username: (e) => e.b ? `изменил(а) ссылку на t.me/${e.b}` : 'убрал(а) публичную ссылку', photo: () => 'изменил(а) фото',
    signatures: (e) => e.a === 'on' ? 'включил(а) подписи' : 'выключил(а) подписи', pinned: (e) => e.a ? `закрепил(а) «${e.a}»` : 'открепил(а) сообщение', edit: (e) => `изменил(а) сообщение: «${e.b}»`, delete: (e) => `удалил(а) сообщение «${e.a}»`,
    join: () => 'вступил(а)', leave: () => 'вышел(а)', invite: (e, n) => `добавил(а) ${n(e.a)}`, ban: (e, n) => `заблокировал(а) ${n(e.a)}`, unban: (e, n) => `разблокировал(а) ${n(e.a)}`, promote: (e, n) => `назначил(а) администратором ${n(e.a)}`, demote: (e, n) => `снял(а) с должности администратора ${n(e.a)}`,
    prehistory: (e) => e.a === 'on' ? 'скрыл(а) историю от новых участников' : 'открыл(а) историю новым участникам', permissions: () => 'изменил(а) разрешения участников', slowmode: (e) => e.a === '0' ? 'выключил(а) медленный режим' : `включил(а) медленный режим: ${e.a} с`,
    join_invite: () => 'вступил(а) по пригласительной ссылке', invite_revoke: () => 'отозвал(а) пригласительную ссылку', invite_delete: () => 'удалил(а) пригласительную ссылку', ttl: (e) => e.a === '0' ? 'выключил(а) автоудаление' : 'включил(а) автоудаление',
    join_request: (e, n) => `вступил(а), заявку одобрил(а) ${n(e.a)}`, noforwards: (e) => e.a === 'on' ? 'запретил(а) копирование' : 'разрешил(а) копирование', reactions: () => 'изменил(а) доступные реакции',
    topic_create: (e) => e.a ? `создал(а) тему «${e.a}»` : 'создал(а) тему', topic_edit: (e) => e.a ? `изменил(а) тему «${e.a}»` : 'изменил(а) тему', topic_delete: (e) => e.a ? `удалил(а) тему «${e.a}»` : 'удалил(а) тему', other: () => 'другое действие' },
  uk: { title: (e) => `змінив(ла) назву на «${e.b}»`, about: () => 'змінив(ла) опис', username: (e) => e.b ? `змінив(ла) посилання на t.me/${e.b}` : 'прибрав(ла) публічне посилання', photo: () => 'змінив(ла) фото',
    signatures: (e) => e.a === 'on' ? 'увімкнув(ла) підписи' : 'вимкнув(ла) підписи', pinned: (e) => e.a ? `закріпив(ла) «${e.a}»` : 'відкріпив(ла) повідомлення', edit: (e) => `змінив(ла) повідомлення: «${e.b}»`, delete: (e) => `видалив(ла) повідомлення «${e.a}»`,
    join: () => 'приєднався(лася)', leave: () => 'вийшов(ла)', invite: (e, n) => `додав(ла) ${n(e.a)}`, ban: (e, n) => `заблокував(ла) ${n(e.a)}`, unban: (e, n) => `розблокував(ла) ${n(e.a)}`, promote: (e, n) => `призначив(ла) адміністратором ${n(e.a)}`, demote: (e, n) => `зняв(ла) з посади адміністратора ${n(e.a)}`,
    prehistory: (e) => e.a === 'on' ? 'приховав(ла) історію від нових учасників' : 'відкрив(ла) історію новим учасникам', permissions: () => 'змінив(ла) дозволи учасників', slowmode: (e) => e.a === '0' ? 'вимкнув(ла) повільний режим' : `увімкнув(ла) повільний режим: ${e.a} с`,
    join_invite: () => 'приєднався(лася) за запрошувальним посиланням', invite_revoke: () => 'відкликав(ла) запрошувальне посилання', invite_delete: () => 'видалив(ла) запрошувальне посилання', ttl: (e) => e.a === '0' ? 'вимкнув(ла) автовидалення' : 'увімкнув(ла) автовидалення',
    join_request: (e, n) => `приєднався(лася), заявку схвалив(ла) ${n(e.a)}`, noforwards: (e) => e.a === 'on' ? 'заборонив(ла) копіювання' : 'дозволив(ла) копіювання', reactions: () => 'змінив(ла) доступні реакції',
    topic_create: (e) => e.a ? `створив(ла) тему «${e.a}»` : 'створив(ла) тему', topic_edit: (e) => e.a ? `змінив(ла) тему «${e.a}»` : 'змінив(ла) тему', topic_delete: (e) => e.a ? `видалив(ла) тему «${e.a}»` : 'видалив(ла) тему', other: () => 'інша дія' },
  en: { title: (e) => `changed the name to "${e.b}"`, about: () => 'changed the description', username: (e) => e.b ? `changed the link to t.me/${e.b}` : 'removed the public link', photo: () => 'changed the photo',
    signatures: (e) => e.a === 'on' ? 'turned signatures on' : 'turned signatures off', pinned: (e) => e.a ? `pinned "${e.a}"` : 'unpinned a message', edit: (e) => `edited a message: "${e.b}"`, delete: (e) => `deleted the message "${e.a}"`,
    join: () => 'joined', leave: () => 'left', invite: (e, n) => `added ${n(e.a)}`, ban: (e, n) => `banned ${n(e.a)}`, unban: (e, n) => `unbanned ${n(e.a)}`, promote: (e, n) => `made ${n(e.a)} an admin`, demote: (e, n) => `dismissed ${n(e.a)} as an admin`,
    prehistory: (e) => e.a === 'on' ? 'hid the history from new members' : 'made the history visible to new members', permissions: () => 'changed the members\' permissions', slowmode: (e) => e.a === '0' ? 'turned slow mode off' : `turned slow mode on: ${e.a} s`,
    join_invite: () => 'joined with an invite link', invite_revoke: () => 'revoked an invite link', invite_delete: () => 'deleted an invite link', ttl: (e) => e.a === '0' ? 'turned auto-delete off' : 'turned auto-delete on',
    join_request: (e, n) => `joined, approved by ${n(e.a)}`, noforwards: (e) => e.a === 'on' ? 'restricted saving content' : 'allowed saving content', reactions: () => 'changed the allowed reactions',
    topic_create: (e) => e.a ? `created the topic "${e.a}"` : 'created a topic', topic_edit: (e) => e.a ? `edited the topic "${e.a}"` : 'edited a topic', topic_delete: (e) => e.a ? `deleted the topic "${e.a}"` : 'deleted a topic', other: () => 'another action' },
};
export function logText(e, names) {
  const table = LOG[getLang()] || LOG.en;
  return (table[e.kind] || table.other)(e, names);
}
