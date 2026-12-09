import type { StaticImageData } from "next/image";

import carloAcutisImg from "../../public/saints/carlo-acutis.jpg";
import dominicoSavioImg from "../../public/saints/dominico-savio.jpg";
import ducMePhuHoImg from "../../public/saints/duc-me-phu-ho.jpg";
import gioanBoscoImg from "../../public/saints/gioan-bosco.jpg";
import lauraVicunaImg from "../../public/saints/laura-vicuna.jpg";
import mariaMazzarelloImg from "../../public/saints/maria-mazzarello.jpg";
import phanxicoSalesioImg from "../../public/saints/phanxico-salesio.jpg";
import teresaHaiDongGiesuImg from "../../public/saints/teresa-hai-dong-giesu.jpg";
import thanhGiuseImg from "../../public/saints/thanh-giuse.jpg";
import tomaAquinoImg from "../../public/saints/toma-aquino.jpg";

export type SaintQuote = {
  text: string;
  context?: string;
};

export type ScriptureVerse = {
  text: string;
  reference: string;
  theme?: string;
};

export type SaintInspiration = {
  id: string;
  name: string;
  shortName: string;
  title: string;
  feastDay: string;
  image: StaticImageData;
  accentColor: string;
  scriptures: readonly ScriptureVerse[];
  quotes: readonly SaintQuote[];
};

export const SAINTS_INSPIRATION: readonly SaintInspiration[] = [
  {
    id: "gioan-bosco",
    name: "Thánh Gioan Bosco",
    shortName: "Thánh Gioan Bosco",
    title: "Cha và Thầy của giới trẻ — Đấng Sáng Lập Gia đình Salêdiêng",
    feastDay: "Lễ kính: 31/01",
    image: gioanBoscoImg,
    accentColor: "from-blue-700 to-indigo-800",
    scriptures: [
      {
        text: "Hãy để trẻ em đến với Thầy, đừng ngăn cấm chúng, vì Nước Thiên Chúa là của những ai giống như chúng.",
        reference: "Mc 10,14",
        theme: "Yêu thương trẻ nhỏ",
      },
      {
        text: "Ai tiếp đón một em nhỏ như em này vì danh Thầy, là tiếp đón chính Thầy.",
        reference: "Mt 18,5",
        theme: "Sứ mạng giáo dục",
      },
      {
        text: "Hãy dạy cho trẻ thơ con đường nó phải theo, dù đến tuổi già, nó cũng sẽ không rời bỏ.",
        reference: "Cn 22,6",
        theme: "Đào tạo nhân cách",
      },
      {
        text: "Các mục tử nhân lành hy sinh mạng sống mình cho đoàn chiên.",
        reference: "Ga 10,11",
        theme: "Tận hiến phục vụ",
      },
      {
        text: "Anh em hãy phục vụ Đức Chúa với niềm hoan hỷ, hãy tiến vào trước Thánh Nhan Người giữa tiếng hò reo.",
        reference: "Tv 100,2",
        theme: "Niềm vui phục vụ",
      },
    ],
    quotes: [
      {
        text: "Giáo dục là chuyện của con tim.",
        context: "Hệ thống Dự phòng Salêdiêng",
      },
      {
        text: "Không chỉ yêu thương các em là đủ, nhưng phải làm cho các em biết rằng mình được yêu thương.",
        context: "Thư từ Rôma, 1884",
      },
      {
        text: "Hãy vui tươi, học hành chăm chỉ và làm điều thiện — đó là con đường nên thánh.",
        context: "Lời nhắn nhủ giới trẻ",
      },
      {
        text: "Xin cho con các linh hồn, còn mọi sự khác xin Chúa cứ lấy đi.",
        context: "Châm ngôn đời sống (Da mihi animas, caetera tolle)",
      },
      {
        text: "Với lòng nhân hậu, lý trí và tôn giáo, không có tâm hồn nào lại không thể cảm hóa.",
        context: "Ba trụ cột của Hệ thống Dự phòng",
      },
    ],
  },
  {
    id: "duc-me-phu-ho",
    name: "Đức Mẹ Phù Hộ Các Giáo Hữu",
    shortName: "Đức Mẹ Phù Hộ",
    title: "Mẹ và Nữ Vương Gia đình Salêdiêng — Dòng Con Đức Mẹ Phù Hộ (FMA)",
    feastDay: "Lễ trọng: 24/05",
    image: ducMePhuHoImg,
    accentColor: "from-sky-600 to-blue-800",
    scriptures: [
      {
        text: "Người bảo gì, các anh cứ việc làm theo.",
        reference: "Ga 2,5",
        theme: "Vâng theo Lời Chúa",
      },
      {
        text: "Linh hồn tôi ngợi khen Đức Chúa, thần trí tôi hớn hở vui mừng vì Thiên Chúa, Đấng cứu độ tôi.",
        reference: "Lc 1,46-47",
        theme: "Bài ca Magnificat",
      },
      {
        text: "Vâng, tôi đây là nữ tỳ của Chúa, xin Chúa cứ làm cho tôi như lời sứ thần nói.",
        reference: "Lc 1,38",
        theme: "Xin vâng trong tin yêu",
      },
      {
        text: "Phúc thay em là kẻ đã tin rằng lời Chúa phán với em sẽ được thực hiện.",
        reference: "Lc 1,45",
        theme: "Đức tin vững vàng",
      },
    ],
    quotes: [
      {
        text: "Chính Mẹ đã làm mọi sự.",
        context: "Thánh Gioan Bosco nói về Đức Mẹ Phù Hộ",
      },
      {
        text: "Hãy tín thác mọi sự vào Chúa Giêsu Thánh Thể và Đức Mẹ Phù Hộ, rồi bạn sẽ thấy phép lạ là gì.",
        context: "Linh đạo Đức Mẹ Phù Hộ Salêdiêng",
      },
      {
        text: "Đức Mẹ luôn bước đi trong ngôi nhà này và che chở từng giáo viên cùng từng học sinh.",
        context: "Truyền thống St. Mary's House — FMA",
      },
    ],
  },
  {
    id: "maria-mazzarello",
    name: "Thánh Maria Đôminica Mazzarello",
    shortName: "Mẹ Mazzarello",
    title: "Đồng Sáng Lập Dòng Con Đức Mẹ Phù Hộ (FMA)",
    feastDay: "Lễ kính: 13/05",
    image: mariaMazzarelloImg,
    accentColor: "from-cyan-700 to-blue-800",
    scriptures: [
      {
        text: "Anh em hãy vui luôn trong niềm vui của Chúa. Tôi nhắc lại: vui lên anh em!",
        reference: "Pl 4,4",
        theme: "Niềm vui đích thực",
      },
      {
        text: "Đây là điều răn của Thầy: anh em hãy yêu thương nhau như Thầy đã yêu thương anh em.",
        reference: "Ga 15,12",
        theme: "Tình bác ái",
      },
      {
        text: "Bất cứ làm việc gì, anh em hãy hết lòng mà làm, như thể làm cho Chúa chứ không phải cho người đời.",
        reference: "Cl 3,23",
        theme: "Tận tâm mỗi ngày",
      },
      {
        text: "Lòng vui vẻ làm cho nét mặt tươi vui.",
        reference: "Cn 15,13",
        theme: "Tinh thần lạc quan",
      },
    ],
    quotes: [
      {
        text: "Hãy vui tươi lên, vì niềm vui là dấu chỉ của một trái tim yêu mến Chúa thật nhiều.",
        context: "Thư gửi các chị em FMA",
      },
      {
        text: "Mỗi công việc nhỏ bé làm vì lòng yêu mến Chúa đều trở nên quý giá vô cùng.",
        context: "Tinh thần Mornese",
      },
      {
        text: "Chớ gì trong nhà chúng ta luôn tràn ngập tình bác ái, sự đơn sơ và niềm vui thánh thiện.",
        context: "Lời huấn dụ của Mẹ Mazzarello",
      },
      {
        text: "Hãy để lòng khiêm nhường và đức ái hướng dẫn từng lời nói, từng cử chỉ của chúng ta.",
        context: "Thư của Mẹ Mazzarello",
      },
    ],
  },
  {
    id: "dominico-savio",
    name: "Thánh Đôminicô Saviô",
    shortName: "Thánh Đôminicô Saviô",
    title: "Học trò xuất sắc của Thánh Gioan Bosco — Bổn mạng thiếu nhi & học sinh",
    feastDay: "Lễ kính: 06/05",
    image: dominicoSavioImg,
    accentColor: "from-amber-600 to-orange-700",
    scriptures: [
      {
        text: "Đừng để ai coi thường bạn vì bạn còn trẻ; trái lại, hãy nên gương mẫu cho các tín hữu về lời ăn tiếng nói, cách cư xử, đức ái, đức tin và lòng thanh khiết.",
        reference: "1 Tm 4,12",
        theme: "Gương sáng tuổi trẻ",
      },
      {
        text: "Phúc thay ai có tâm hồn trong sạch, vì họ sẽ được nhìn thấy Thiên Chúa.",
        reference: "Mt 5,8",
        theme: "Tâm hồn trong sáng",
      },
      {
        text: "Anh em hãy vui mừng luôn mãi, hãy cầu nguyện không ngừng, hãy tạ ơn trong mọi hoàn cảnh.",
        reference: "1 Tx 5,16-18",
        theme: "Sống vui và tạ ơn",
      },
      {
        text: "Các con là ánh sáng cho trần gian. Ánh sáng của các con phải chiếu giãi trước mặt thiên hạ.",
        reference: "Mt 5,14.16",
        theme: "Ánh sáng giữa đời",
      },
    ],
    quotes: [
      {
        text: "Ở đây, chúng ta làm cho sự thánh thiện hệ tại ở việc sống thật vui tươi.",
        context: "Nói với bạn học tại Nguyện xá Valdocco",
      },
      {
        text: "Con không thể làm những việc lớn lao, nhưng con muốn làm mọi việc nhỏ bé để tôn vinh Thiên Chúa.",
        context: "Tâm tình dâng hiến",
      },
      {
        text: "Thà chết chứ không phạm tội.",
        context: "Quyết tâm ngày Rước lễ lần đầu",
      },
      {
        text: "Chúa Giêsu và Mẹ Maria sẽ là những người bạn thân thiết nhất của con.",
        context: "Quyết tâm tuổi thơ",
      },
    ],
  },
  {
    id: "laura-vicuna",
    name: "Chân phước Laura Vicuña",
    shortName: "Chân phước Laura",
    title: "Thiếu nữ Salêdiêng — Học sinh của các Sơ FMA, mẫu gương hiếu thảo",
    feastDay: "Lễ nhớ: 22/01",
    image: lauraVicunaImg,
    accentColor: "from-rose-600 to-pink-700",
    scriptures: [
      {
        text: "Không có tình thương nào cao cả hơn tình thương của người đã hy sinh tính mạng vì bạn hữu của mình.",
        reference: "Ga 15,13",
        theme: "Tình yêu hy sinh",
      },
      {
        text: "Ngươi hãy thảo kính cha mẹ, để được sống lâu trên đất mà Đức Chúa, Thiên Chúa của ngươi, ban cho ngươi.",
        reference: "Xh 20,12",
        theme: "Lòng hiếu thảo",
      },
      {
        text: "Đức Chúa ở gần những tấm lòng tan vỡ, cứu những tâm thần bị giập nát.",
        reference: "Tv 34,19",
        theme: "Chúa nâng đỡ",
      },
      {
        text: "Ai bền đỗ đến cùng, kẻ ấy sẽ được cứu thoát.",
        reference: "Mt 24,13",
        theme: "Can đảm bền đỗ",
      },
    ],
    quotes: [
      {
        text: "Lạy Chúa, con muốn yêu mến Chúa và phụng sự Chúa suốt cả cuộc đời con.",
        context: "Lời cầu nguyện của Laura Vicuña",
      },
      {
        text: "Đối với con, cầu nguyện hay làm việc cũng như nhau, miễn là tất cả đều vì yêu mến Chúa.",
        context: "Đời sống thường ngày tại trường FMA Junín de los Andes",
      },
      {
        text: "Con sẵn sàng đón nhận mọi hy sinh để mang lại bình an và hạnh phúc cho gia đình mình.",
        context: "Gương hiếu thảo Salêdiêng",
      },
    ],
  },
  {
    id: "phanxico-salesio",
    name: "Thánh Phanxicô Salêsiô",
    shortName: "Thánh Phanxicô Salêsiô",
    title: "Quan thầy Gia đình Salêdiêng — Tiến sĩ Hội Thánh về lòng hiền hậu",
    feastDay: "Lễ kính: 24/01",
    image: phanxicoSalesioImg,
    accentColor: "from-violet-700 to-purple-900",
    scriptures: [
      {
        text: "Anh em hãy mang lấy ách của tôi, và hãy học với tôi, vì tôi có lòng hiền hậu và khiêm nhường.",
        reference: "Mt 11,29",
        theme: "Hiền hậu và khiêm nhường",
      },
      {
        text: "Đức mến thì nhẫn nhục, hiền hậu, không ghen tương, không vênh vang, không tự đắc.",
        reference: "1 Cr 13,4",
        theme: "Bài ca đức mến",
      },
      {
        text: "Lời đáp dịu dàng làm nguôi cơn giận, tiếng nói gắt gỏng khơi dậy bất hòa.",
        reference: "Cn 15,1",
        theme: "Ngôn từ hiền hòa",
      },
      {
        text: "Phúc thay ai hiền lành, vì họ sẽ được Đất Hứa làm gia nghiệp.",
        reference: "Mt 5,5",
        theme: "Mối phúc hiền lành",
      },
    ],
    quotes: [
      {
        text: "Một giọt mật thu hút nhiều ong hơn cả một thùng giấm.",
        context: "Tinh thần hiền hậu trong giáo dục",
      },
      {
        text: "Hãy là chính mình, và hãy sống thật tốt đẹp vai trò của mình để tôn vinh Đấng Tạo Hóa.",
        context: "Khởi đầu Đời sống Đạo đức",
      },
      {
        text: "Không có gì mạnh mẽ hơn sự hiền hậu, và không có gì hiền hậu hơn sức mạnh thật sự.",
        context: "Thư hướng dẫn thiêng liêng",
      },
      {
        text: "Hãy nở hoa ở nơi Thiên Chúa đã gieo trồng bạn.",
        context: "Lời khuyên sống ơn gọi mỗi ngày",
      },
    ],
  },
  {
    id: "thanh-giuse",
    name: "Thánh Giuse",
    shortName: "Thánh Giuse",
    title: "Bạn trăm năm Đức Maria — Bổn mạng các nhà giáo dục và người lao động",
    feastDay: "Lễ trọng: 19/03",
    image: thanhGiuseImg,
    accentColor: "from-amber-700 to-yellow-800",
    scriptures: [
      {
        text: "Ông Giuse là người công chính.",
        reference: "Mt 1,19",
        theme: "Đời sống công chính",
      },
      {
        text: "Khá lắm, hỡi đầy tớ tài giỏi và trung thành! Được giao ít mà anh đã trung thành, thì tôi sẽ giao nhiều cho anh.",
        reference: "Mt 25,21",
        theme: "Trung tín trong bổn phận",
      },
      {
        text: "Hãy phó thác đường đời cho Chúa, tin tưởng vào Người, Người sẽ ra tay.",
        reference: "Tv 37,5",
        theme: "Phó thác và tin cậy",
      },
      {
        text: "Ví như Chúa chẳng xây nhà, thợ nề vất vả cũng là uổng công.",
        reference: "Tv 127,1",
        theme: "Lao động cùng Chúa",
      },
    ],
    quotes: [
      {
        text: "Sự thinh lặng tận tụy và trách nhiệm mỗi ngày là lời cầu nguyện đẹp nhất dâng lên Thiên Chúa.",
        context: "Gương sống âm thầm của Thánh Giuse",
      },
      {
        text: "Mọi công việc chân chính, dù nhỏ bé nhất, đều góp phần xây dựng Nước Trời khi được làm với tình yêu.",
        context: "Tinh thần Thánh Giuse Thợ",
      },
      {
        text: "Trong mọi thử thách, lòng tin tưởng và vâng phục sẽ mở ra con đường bình an.",
        context: "Suy niệm về Thánh Giuse",
      },
    ],
  },
  {
    id: "teresa-hai-dong-giesu",
    name: "Thánh Têrêsa Hài Đồng Giêsu",
    shortName: "Thánh Têrêsa",
    title: "Tiến sĩ Hội Thánh — Con đường nhỏ của tình yêu và sự phó thác",
    feastDay: "Lễ nhớ: 01/10",
    image: teresaHaiDongGiesuImg,
    accentColor: "from-pink-600 to-rose-800",
    scriptures: [
      {
        text: "Thầy bảo thật anh em: nếu anh em không trở lại mà nên như trẻ nhỏ, thì sẽ chẳng được vào Nước Trời.",
        reference: "Mt 18,3",
        theme: "Tinh thần thơ ấu",
      },
      {
        text: "Giả như tôi nói được các thứ tiếng loài người và thiên thần, mà không có đức mến, thì tôi cũng chẳng khác gì thanh la phèng phèng.",
        reference: "1 Cr 13,1",
        theme: "Tình yêu là tất cả",
      },
      {
        text: "Mọi sự anh em làm, hãy làm vì lòng bác ái.",
        reference: "1 Cr 16,14",
        theme: "Con đường tình yêu",
      },
      {
        text: "Chính trong thinh lặng và tin cậy mà các ngươi sẽ tìm thấy sức mạnh.",
        reference: "Is 30,15",
        theme: "Bình an nội tâm",
      },
    ],
    quotes: [
      {
        text: "Hãy làm những việc bình thường với một tình yêu phi thường.",
        context: "Con đường nhỏ thiêng liêng",
      },
      {
        text: "Trong trái tim Hội Thánh, Mẹ của con, con sẽ là Tình Yêu.",
        context: "Tự thuật Một Tâm Hồn",
      },
      {
        text: "Mọi sự đều là hồng ân.",
        context: "Lời cuối cùng của Thánh Têrêsa",
      },
      {
        text: "Nhặt một chiếc kim vì lòng yêu mến cũng có thể cứu được một linh hồn.",
        context: "Gương sống mỗi ngày",
      },
    ],
  },
  {
    id: "carlo-acutis",
    name: "Thánh Carlo Acutis",
    shortName: "Thánh Carlo Acutis",
    title: "Vị Thánh trẻ thời đại số — Người bạn đồng hành của học sinh hôm nay",
    feastDay: "Lễ nhớ: 12/10",
    image: carloAcutisImg,
    accentColor: "from-red-600 to-amber-700",
    scriptures: [
      {
        text: "Tôi có thể làm được mọi sự nhờ Đấng ban sức mạnh cho tôi.",
        reference: "Pl 4,13",
        theme: "Sức mạnh nơi Chúa",
      },
      {
        text: "Lời Chúa là ngọn đèn soi cho con bước, là ánh sáng chỉ đường con đi.",
        reference: "Tv 119,105",
        theme: "Ánh sáng dẫn lối",
      },
      {
        text: "Thầy là Đường, là Sự Thật và là Sự Sống.",
        reference: "Ga 14,6",
        theme: "Định hướng cuộc đời",
      },
      {
        text: "Anh em đừng rập theo đời này, nhưng hãy cải biến con người mình bằng cách đổi mới tâm thần.",
        reference: "Rm 12,2",
        theme: "Sống bản sắc tốt đẹp",
      },
    ],
    quotes: [
      {
        text: "Mọi người sinh ra đều là bản chính, nhưng nhiều người lại chết đi như một bản sao.",
        context: "Lời nhắn gửi giới trẻ và học sinh",
      },
      {
        text: "Thánh Thể là con đường cao tốc dẫn tôi lên Thiên Đàng.",
        context: "Linh đạo Thánh Thể của Carlo Acutis",
      },
      {
        text: "Hạnh phúc là biết hướng ánh nhìn về Chúa; buồn phiền là chỉ biết nhìn vào chính mình.",
        context: "Suy tư của Carlo Acutis",
      },
      {
        text: "Luôn luôn kết hợp với Chúa Giêsu: đó là chương trình sống của tôi.",
        context: "Châm ngôn đời sống",
      },
    ],
  },
  {
    id: "toma-aquino",
    name: "Thánh Tôma Aquinô",
    shortName: "Thánh Tôma Aquinô",
    title: "Tiến sĩ Thiên Thần — Quan thầy các trường học, giáo viên và học sinh",
    feastDay: "Lễ nhớ: 28/01",
    image: tomaAquinoImg,
    accentColor: "from-slate-700 to-blue-900",
    scriptures: [
      {
        text: "Lòng kính sợ Đức Chúa là bước đầu của tri thức.",
        reference: "Cn 1,7",
        theme: "Khởi nguồn khôn ngoan",
      },
      {
        text: "Nếu ai trong anh em thiếu đức khôn ngoan, thì hãy cầu xin Thiên Chúa, Đấng ban cho mọi người cách rộng rãi.",
        reference: "Gc 1,5",
        theme: "Cầu xin ơn khôn ngoan",
      },
      {
        text: "Sự thật sẽ giải phóng các ông.",
        reference: "Ga 8,32",
        theme: "Tìm kiếm chân lý",
      },
      {
        text: "Những bậc hiền triết sẽ rực rỡ như ánh sáng bầu trời, và những người dẫn đưa nhiều kẻ tới đường công chính sẽ chiếu sáng như những vì sao mãi mãi.",
        reference: "Đn 12,3",
        theme: "Vinh quang nhà giáo",
      },
    ],
    quotes: [
      {
        text: "Yêu thương là mong muốn điều tốt đẹp nhất cho người khác.",
        context: "Tổng luận Thần học (Summa Theologiae)",
      },
      {
        text: "Lạy Chúa, xin ban cho con trí tuệ sáng suốt để hiểu, trí nhớ bền vững để giữ, và tâm hồn khiêm nhường để dạy và học.",
        context: "Kinh nguyện trước giờ học",
      },
      {
        text: "Ân sủng không hủy diệt tự nhiên, nhưng kiện toàn tự nhiên.",
        context: "Triết lý giáo dục Công giáo",
      },
    ],
  },
] as const;

export const TOTAL_SCRIPTURES_COUNT = SAINTS_INSPIRATION.reduce(
  (sum, item) => sum + item.scriptures.length,
  0,
);
