// Test data only. Production scenes are composed by the model, not selected from these fixtures.
const action = (state, target, label, interaction, from, to) => ({state,target,label,interaction,from,to});
const check = (a, effect, property, direction, given) => ({state:a.state,from:a.from,to:a.to,effect,property,direction,...(given && {given})});
const make = (id, question, takeaway, caption, actions, checks, objects, topic='physics') => ({
  id, question, copy:{takeaway,action:caption,before:'Исходное расположение',after:'Другое расположение'},
  contract:{interaction:'explore',check:null,actions,checks},
  draft:`root = SceneDraft({title:${JSON.stringify(question)},topic:"${topic}",sceneTitle:"Исследуйте схему",resetLabel:"Вернуть всё на место",objects:[${objects}],duration:4,unit:"с",speed:1,caption:${JSON.stringify(caption)}})`,
});
const load=action('$load','load','Переместите груз','dragX',240,320);
const support=action('$support','support','Переместите опору','dragX',80,160);
const lightX=action('$lightX','light','Переместите источник по горизонтали','dragX',70,110);
const lightY=action('$lightY','light','Переместите источник по вертикали','dragY',80,140);
const obstacle=action('$obstacle','obstacle','Переместите преграду','dragX',190,230);
const a=action('$first','first','Первый выключатель','click',0,1);
const b=action('$second','second','Второй выключатель','click',0,1);
const ax=action('$ax','a','Переместите A по горизонтали','dragX',60,100);
const ay=action('$ay','a','Переместите A по вертикали','dragY',60,100);
const bx=action('$bx','b','Переместите B по горизонтали','dragX',240,300);
const by=action('$by','b','Переместите B по вертикали','dragY',150,190);
const ratio='(340-$lightX)/($obstacle+8-$lightX)';
const top=`$lightY+(105-$lightY)*${ratio}`;
const bottom=`$lightY+(135-$lightY)*${ratio}`;
export const explorationFixtures=[
  make('distance','Как расстояние между точками связано с теоремой Пифагора?',
    'Отрезок между точками — гипотенуза прямоугольного треугольника, катеты которого равны разностям координат.',
    'Двигайте обе точки в двух направлениях. Синий отрезок соединяет точки, пунктирные катеты показывают разности координат. Схема на плоскости.',
    [ax,ay,bx,by],[check(ax,'distance','length','decrease'),check(ay,'distance','length','decrease'),check(bx,'distance','length','increase'),check(by,'distance','length','increase')],`
    {kind:"path",points:[{x:$ax,y:$ay},{x:$bx,y:$ay},{x:$bx,y:$by}],dashed:true,color:"muted"},
    {kind:"line",id:"distance",x1:$ax,y1:$ay,x2:$bx,y2:$by,color:"blue",width:3},
    {kind:"circle",id:"a",x:$ax,y:$ay,r:10,color:"orange",fill:true},
    {kind:"circle",id:"b",x:$bx,y:$by,r:10,color:"blue",fill:true},
    {kind:"text",x:$ax-5,y:$ay-18,text:"A"},
    {kind:"text",x:$bx-5,y:$by+30,text:"B"}`,'math'),
  make('lever','Почему положение опоры меняет действие рычага?',
    'При постоянной силе момент растёт с расстоянием между грузом и опорой.',
    'Двигайте груз и опору вдоль балки. Синяя размерная линия показывает плечо силы. Балка удерживается горизонтально; это схема, а не расчёт её движения.',
    [load,support],[check(load,'arm','length','increase'),check(support,'arm','length','decrease')],`
    {kind:"line",x1:40,y1:135,x2:365,y2:135},
    {kind:"line",x1:$support,y1:135,x2:$support,y2:65,dashed:true,color:"muted"},
    {kind:"line",id:"arm",x1:$support,y1:65,x2:$load,y2:65,arrow:true,color:"blue"},
    {kind:"circle",id:"load",x:$load,y:120,r:14,color:"orange",fill:true},
    {kind:"path",id:"support",points:[{x:$support,y:135},{x:$support-15,y:165},{x:$support+15,y:165}],closed:true,color:"blue",fill:true},
    {kind:"text",x:40,y:205,text:"Оранжевый — груз. Синий — опора."}`),
  make('shadow','От чего зависит размер и положение тени?',
    'Тень задаётся лучами от источника через края преграды: её размер и положение зависят от взаимного расположения источника, преграды и экрана.',
    'Двигайте оранжевый источник в двух направлениях и преграду вдоль лучей. Тень на экране меняется по геометрии прямых лучей. Точечный источник, непрозрачная преграда; схема.',
    [lightX,lightY,obstacle],[check(lightX,'shadow','height','increase'),check(lightY,'shadow','y','decrease'),check(obstacle,'shadow','height','decrease')],`
    {kind:"line",x1:344,y1:25,x2:344,y2:230,color:"muted"},
    {kind:"line",x1:$lightX,y1:$lightY,x2:340,y2:${top},color:"orange"},
    {kind:"line",x1:$lightX,y1:$lightY,x2:340,y2:${bottom},color:"orange"},
    {kind:"rect",id:"shadow",x:340,y:${top},w:8,h:30*${ratio},color:"ink",fill:true},
    {kind:"circle",id:"light",x:$lightX,y:$lightY,r:11,color:"orange",fill:true},
    {kind:"rect",id:"obstacle",x:$obstacle,y:105,w:8,h:30,fill:true},
    {kind:"text",x:290,y:232,text:"Экран"}`),
  make('circuit','Почему в последовательной цепи нужны оба замкнутых выключателя?',
    'Разрыв в любом месте последовательной цепи прерывает ток: лампа светится, когда замкнуты оба выключателя.',
    'Нажимайте на синие контакты. Замкните оба выключателя, затем разомкните любой. Лампа светится только при непрерывном пути через источник. Идеализированная цепь.',
    [a,b],[check(a,'lamp','opacity','increase',{'$second':1}),check(b,'lamp','opacity','increase',{'$first':1})],`
    {kind:"path",points:[{x:95,y:80},{x:50,y:80},{x:50,y:180},{x:190,y:180}]},
    {kind:"line",x1:125,y1:80,x2:245,y2:80},
    {kind:"path",points:[{x:275,y:80},{x:340,y:80},{x:340,y:112}]},
    {kind:"path",points:[{x:340,y:148},{x:340,y:180},{x:210,y:180}]},
    {kind:"line",x1:190,y1:164,x2:190,y2:196},
    {kind:"line",x1:210,y1:171,x2:210,y2:189},
    {kind:"circle",x:340,y:130,r:18},
    {kind:"circle",id:"lamp",x:340,y:130,r:15,color:"orange",fill:true,opacity:$first*$second},
    {kind:"line",x1:95,y1:80,x2:125,y2:$first==0?55:80,color:"blue",width:3},
    {kind:"line",x1:245,y1:80,x2:275,y2:$second==0?55:80,color:"blue",width:3},
    {kind:"circle",id:"first",x:95,y:80,r:8,color:"blue",fill:true},
    {kind:"circle",id:"second",x:245,y:80,r:8,color:"blue",fill:true},
    {kind:"text",x:152,y:222,text:"Источник тока"}`),
];
